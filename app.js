(function(){

  const C=window.VERTS_CLOUD_CONFIG||{};
  const sb=window.supabase.createClient(C.url,C.publishableKey);
  const app=document.getElementById('app');

  const fmt=n=>new Intl.NumberFormat('fr-FR',{
    style:'currency',
    currency:'EUR'
  }).format(Number(n)||0);

  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({
    '&':'&amp;',
    '<':'&lt;',
    '>':'&gt;',
    '"':'&quot;',
    "'":'&#39;'
  }[c]));

const icons={home:'<path d="m3 10 9-7 9 7v10H4V10"/><path d="M9 20v-7h6v7"/>',matches:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18m-13 5h2m4 0h2"/>',tickets:'<path d="M3 7h18v4a2 2 0 0 0 0 4v4H3v-4a2 2 0 0 0 0-4zM15 7v2m0 3v2m0 3v2"/>',accounts:'<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18m-6 4h6v4h-6a2 2 0 0 1 0-4z"/>',chat:'<path d="M21 11a9 9 0 0 1-9 9 9 9 0 0 1-4-.9L3 21l1.9-5A9 9 0 1 1 21 11zM8 11h.01M12 11h.01M16 11h.01"/>',profile:'<circle cx="12" cy="8" r="3"/><path d="M5 21v-2a7 7 0 0 1 14 0v2"/>',bell:'<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0"/>',arrow:'<path d="M4 12h15m-6-6 6 6-6 6"/>',pin:'<path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0z"/><circle cx="12" cy="10" r="2"/>',settings:'<path d="M4 7h16M4 12h16M4 17h16"/><circle cx="8" cy="7" r="2" fill="#132d23"/><circle cx="16" cy="12" r="2" fill="#132d23"/>',check:'<path d="m5 12 4 4L19 6"/>',refresh:'<path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',logout:'<path d="M10 3H4v18h6M10 12h11m-5-5 5 5-5 5"/>'};const I=n=>`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${icons[n]||icons.arrow}</svg>`;
  let profile=null;
  let currentPage='home';
  let appData=null;
  const cancelBusy=new Set();
  const locallyConfirmedCancellations=new Map();
  // Mise à jour des attributions sans toucher aux billets ou aux paiements.
  let attendanceChannel=null;
  let attendanceRefreshTimer=null;
  let dataRefreshInProgress=false;
  let dataRefreshPromise=null;
  let manualRefreshBusy=false;
  let manualRefreshState=null;
  let dataRefreshAgain=false;

  function scheduleSupporterRefresh(delay=250){
    if(!profile || document.visibilityState==='hidden') return;
    clearTimeout(attendanceRefreshTimer);
    attendanceRefreshTimer=setTimeout(()=>refreshSupporterData(),delay);
  }

  function refreshSupporterData(manual=false){
    if(!profile) return Promise.resolve(null);
    if(dataRefreshInProgress){if(!manual)dataRefreshAgain=true;return dataRefreshPromise;}
    dataRefreshInProgress=true;
    dataRefreshPromise=(async()=>{
      try{return await loadData();}
      catch(error){console.error('Actualisation supporter impossible :',error);return null;}
      finally{
        dataRefreshInProgress=false;dataRefreshPromise=null;
        if(dataRefreshAgain){dataRefreshAgain=false;scheduleSupporterRefresh(300);}
      }
    })();
    return dataRefreshPromise;
  }

  function updateManualRefreshUI(){
    const button=document.getElementById('refreshData');if(!button)return;
    const state=manualRefreshState;
    button.disabled=manualRefreshBusy;
    button.setAttribute('aria-busy',String(manualRefreshBusy));
    button.dataset.refreshState=manualRefreshBusy?'loading':state?.kind||'';
    button.querySelector('strong').textContent=manualRefreshBusy?'Actualisation en cours…':'Actualiser mes données';
    const status=button.querySelector('small');
    status.setAttribute('aria-live','polite');
    status.textContent=manualRefreshBusy?'Récupération des données du serveur…':state?.message||'Synchroniser avec le serveur';
  }
  async function manualRefresh(){
    if(manualRefreshBusy||!profile)return;
    const owner=profile.id;
    if(!navigator.onLine){manualRefreshState={kind:'error',message:'Hors connexion — réessaie une fois connecté.'};updateManualRefreshUI();feedback(manualRefreshState.message);return;}
    manualRefreshBusy=true;manualRefreshState=null;updateManualRefreshUI();
    feedback('Actualisation en cours…');
    try{
      const result=await refreshSupporterData(true);
      if(profile?.id!==owner)return;
      if(!result)manualRefreshState={kind:'error',message:'Actualisation impossible. Réessaie dans quelques instants.'};
      else if(!result.complete)manualRefreshState={kind:'warning',message:'Actualisation partielle. Certaines informations sont indisponibles.'};
      else manualRefreshState={kind:'success',message:'Données actualisées à '+parisDate(new Date(),{hour:'2-digit',minute:'2-digit'})};
      feedback(manualRefreshState.message);
    }catch(error){
      if(profile?.id===owner){manualRefreshState={kind:'error',message:'Actualisation impossible. Réessaie.'};feedback(manualRefreshState.message);}
    }finally{manualRefreshBusy=false;updateManualRefreshUI();}
  }

  function listenForAttendanceChanges(){
    if(attendanceChannel){sb.removeChannel(attendanceChannel);attendanceChannel=null;}
    if(!profile) return;
    attendanceChannel=sb.channel('verts-supporter-attribution-'+profile.id)
      .on('postgres_changes',{
        event:'*',schema:'public',table:'match_attendance',
        filter:'supporter_id=eq.'+profile.id
      },()=>scheduleSupporterRefresh())
      .on('postgres_changes',{
        event:'*',schema:'public',table:'matches'
      },()=>scheduleSupporterRefresh())
      .on('postgres_changes',{
        event:'*',schema:'public',table:'tickets',
        filter:'supporter_id=eq.'+profile.id
      },()=>scheduleSupporterRefresh())
      .subscribe((status)=>{
        if(status==='CHANNEL_ERROR'||status==='TIMED_OUT')
          console.warn('Temps réel indisponible ; actualisation au retour dans l’application.');
      });
  }

  document.addEventListener('visibilitychange',()=>{
    if(document.visibilityState==='visible')scheduleSupporterRefresh(100);
  });
  window.addEventListener('focus',()=>scheduleSupporterRefresh(150));

  const VAPID_PUBLIC_KEY='BBQ_yu44yjsf14QgXukM8a7OARhmPczoSSdkcQvWUaYCVJIypvJNNuM5JcbLuPUXo4BlgpSvGQBmRE2iZXpRyCE';

  /* =========================
     CONNEXION
     ========================= */

  let passwordRecoveryMode = false;

  sb.auth.onAuthStateChange((event, session) => {
  if (event === 'PASSWORD_RECOVERY') {
    passwordRecoveryMode = true;
    showPasswordRecovery();
  }
});
  
  function animatePage(){
    const el=document.getElementById('pageContent');
    if(el&&!matchMedia('(prefers-reduced-motion: reduce)').matches)el.animate([{opacity:.55,transform:'translateY(5px)'},{opacity:1,transform:'translateY(0)'}],{duration:190,easing:'ease-out'});
  }
  function feedback(message){
    const el=document.getElementById('mobileFeedback');
    if(!el)return; el.textContent=message; el.hidden=false;
    clearTimeout(feedback.timer); feedback.timer=setTimeout(()=>{el.hidden=true;},2800);
  }
  function haptic(){if(!matchMedia('(prefers-reduced-motion: reduce)').matches&&navigator.vibrate)navigator.vibrate(15);}
  window.addEventListener('offline',()=>{document.getElementById('offlineStatus').hidden=false;});
  window.addEventListener('online',()=>{document.getElementById('offlineStatus').hidden=true;scheduleSupporterRefresh(0);});
  let touchStart=null;
  app.addEventListener('touchstart',e=>{
    if(e.touches.length!==1||!profile||currentPage==='chat'||e.target.closest('button,input,textarea,select,a,dialog')){touchStart=null;return;}
    const t=e.touches[0];touchStart={x:t.clientX,y:t.clientY,top:window.scrollY<2};
  },{passive:true});
  app.addEventListener('touchcancel',()=>{touchStart=null;},{passive:true});
  app.addEventListener('touchend',e=>{
    const start=touchStart;touchStart=null;if(!start||!e.changedTouches.length)return;
    const t=e.changedTouches[0],dx=t.clientX-start.x,dy=t.clientY-start.y;
    if(start.top&&dy>95&&Math.abs(dx)<45&&window.scrollY<2){feedback('Actualisation…');scheduleSupporterRefresh(0);return;}
    // Evite les gestes système sur les bords et les actions dans le chat.
    if(start.x<25||start.x>innerWidth-25||Math.abs(dx)<110||Math.abs(dx)<Math.abs(dy)*2)return;
    const pages=['home','matches','tickets','accounts',...(chatRooms.length?['chat']:[])];const i=pages.indexOf(currentPage),n=i+(dx<0?1:-1);
    if(i>=0&&pages[n])window.changePage(pages[n]);
  },{passive:true});
  async function boot(){

    const {data:{session},error}=await sb.auth.getSession();

    if(error) console.error(error);

    if(passwordRecoveryMode){
  return;
}
    
    if(session){
      await loadProfile();
      return;
    }

    login();
  }

function showPasswordRecovery(){
  app.innerHTML=`
    <div class="login-screen">
      <div class="login-hero">
        <div class="login-stadium-overlay"></div>

        <div class="login-brand">
          <div class="brand-ball">⚽</div>
          <h1>Nouveau mot de passe</h1>
          <p>Choisis ton nouveau mot de passe.</p>
        </div>
      </div>

      <div class="login-card">
        <input
          id="newPassword"
          type="password"
          placeholder="Nouveau mot de passe"
          autocomplete="new-password"
        >

        <input
          id="confirmNewPassword"
          type="password"
          placeholder="Confirmer le mot de passe"
          autocomplete="new-password"
        >

        <button type="button" onclick="saveNewPassword()">
          Enregistrer le nouveau mot de passe
        </button>

        <div id="passwordRecoveryMsg"></div>
      </div>
    </div>
  `;
}

  async function saveNewPassword(){
  const password=document.getElementById('newPassword').value;
  const confirmPassword=document.getElementById('confirmNewPassword').value;
  const msg=document.getElementById('passwordRecoveryMsg');

  if(password.length<6){
    msg.textContent="Le mot de passe doit contenir au moins 6 caractères.";
    return;
  }

  if(password!==confirmPassword){
    msg.textContent="Les deux mots de passe ne correspondent pas.";
    return;
  }

  const {error}=await sb.auth.updateUser({
    password:password
  });

  if(error){
    msg.textContent="Impossible de modifier le mot de passe : "+error.message;
    return;
  }

  passwordRecoveryMode=false;
  await loadProfile();
}
  
  function login(msg=''){

   app.innerHTML=`
  <div class="login-screen">

    <div class="login-hero">

      <div class="login-stadium-overlay"></div>

      <div class="login-brand">

        <div class="brand-ball">⚽</div>

        <h1>
          Les comptes<br>
          <span>des Verts</span>
        </h1>

        <div class="login-subtitle">
          ESPACE SUPPORTER
        </div>

        <div class="login-line"></div>

        <div class="login-passion">
          Fiers d'être Stéphanois
        </div>

      </div>

    </div>


    <div class="login-card">

      <div class="login-title">
        <div class="login-user-icon">●</div>

        <div>
          <h2>Connexion</h2>
          <p>
            Connecte-toi pour retrouver tes matchs<br>
            et tes comptes.
          </p>
        </div>
      </div>


      <div class="login-input-wrap">
        <span class="login-field-icon">✉</span>

        <input
          id="email"
          class="input login-input"
          type="email"
          placeholder="Adresse email"
          autocomplete="email"
        >
      </div>


      <div class="login-input-wrap">
        <span class="login-field-icon">🔒</span>

        <input
          id="password"
          class="input login-input"
          type="password"
          placeholder="Mot de passe"
          autocomplete="current-password"
        >
      </div>


      <button id="send" class="btn yes login-button">
        <span>Se connecter</span>
        <span class="login-arrow">→</span>
      </button>


      <div id="status" class="status ${msg?'':'hidden'}">
        ${esc(msg)}
      </div>

    </div>


    <div class="login-footer">

      <div class="login-quote">
        « Ensemble, toujours plus haut ! »
      </div>

      <div class="login-city">
        SAINT-ÉTIENNE
      </div>

      <div class="login-values">
        PASSION&nbsp;&nbsp;•&nbsp;&nbsp;FIDÉLITÉ&nbsp;&nbsp;•&nbsp;&nbsp;FAMILLE
      </div>

    </div>

  </div>
`;

    document.getElementById('send').onclick=async()=>{

      const email=document
        .getElementById('email')
        .value
        .trim()
        .toLowerCase();

      const password=document
        .getElementById('password')
        .value;


      if(!email||!password){

        const status=document.getElementById('status');

        status.classList.remove('hidden');
        status.textContent='Entre ton email et ton mot de passe.';

        return;
      }


      const {error}=await sb.auth.signInWithPassword({
        email,
        password
      });


      if(error){

        const status=document.getElementById('status');

        status.classList.remove('hidden');
        status.textContent='Erreur de connexion : '+error.message;

        return;
      }


      await loadProfile();
    };
  }


  async function loadProfile(){

    const {data:{user}}=await sb.auth.getUser();

    if(!user){
      return login();
    }


    const r=await sb
      .from('supporters')
      .select('id,name,email,auth_user_id,must_change_password')
      .eq('auth_user_id',user.id)
      .maybeSingle();


    if(r.error||!r.data){

      return login(
        'Ce compte n’est pas encore associé à un supporter. Demande au responsable de vérifier ton compte.'
      );
    }


  profile=r.data;

if(profile.must_change_password){
  return changeFirstPassword();
}

await loadData();
  listenForAttendanceChanges();
  }

  function urlBase64ToUint8Array(base64String){
  const padding='='.repeat((4-base64String.length%4)%4);
  const base64=(base64String+padding)
    .replace(/-/g,'+')
    .replace(/_/g,'/');

  const rawData=window.atob(base64);
  return Uint8Array.from([...rawData].map(char=>char.charCodeAt(0)));
}
  
  function changeFirstPassword(){

  app.innerHTML=`
    <div class="login-screen">

      <div class="login-hero">
        <div class="login-stadium-overlay"></div>

        <div class="login-brand">
          <div class="brand-ball">⚽</div>

          <h1>
            Les comptes<br>
            <span>des Verts</span>
          </h1>

          <div class="login-subtitle">
            PREMIÈRE CONNEXION
          </div>

          <div class="login-line"></div>

          <div class="login-passion">
            Bienvenue ${esc(profile.name)}
          </div>
        </div>
      </div>


      <div class="login-card">

        <div class="login-title">
          <div class="login-user-icon">🔒</div>

          <div>
            <h2>Choisis ton mot de passe</h2>
            <p>
              Pour sécuriser ton compte, remplace ton mot de passe
              temporaire par ton nouveau mot de passe.
            </p>
          </div>
        </div>


        <div class="login-input-wrap">
          <span class="login-field-icon">🔒</span>

          <input
            id="newPassword"
            class="input login-input"
            type="password"
            placeholder="Nouveau mot de passe"
            autocomplete="new-password"
          >
        </div>


        <div class="login-input-wrap">
          <span class="login-field-icon">🔒</span>

          <input
            id="confirmPassword"
            class="input login-input"
            type="password"
            placeholder="Confirmer le mot de passe"
            autocomplete="new-password"
          >
        </div>


        <button id="saveNewPassword" class="btn yes login-button">
          <span>Valider mon mot de passe</span>
          <span class="login-arrow">→</span>
        </button>


        <div id="passwordStatus" class="status hidden"></div>

      </div>

    </div>
  `;


  document.getElementById('saveNewPassword').onclick=async()=>{

    const password=document.getElementById('newPassword').value;
    const confirmation=document.getElementById('confirmPassword').value;
    const status=document.getElementById('passwordStatus');


    if(password.length<8){
      status.classList.remove('hidden');
      status.textContent='Ton mot de passe doit contenir au moins 8 caractères.';
      return;
    }


    if(password!==confirmation){
      status.classList.remove('hidden');
      status.textContent='Les deux mots de passe ne sont pas identiques.';
      return;
    }


    const {error}=await sb.auth.updateUser({
      password:password
    });


    if(error){
      status.classList.remove('hidden');
      status.textContent='Impossible de modifier le mot de passe : '+error.message;
      return;
    }


    const updateResult=await sb.rpc('finish_first_login');


    if(updateResult.error){
      status.classList.remove('hidden');
      status.textContent='Le mot de passe a été modifié, mais la première connexion n’a pas pu être finalisée.';
      return;
    }


    profile.must_change_password=false;

    await loadData();
  };
}


  /* =========================
     CHARGEMENT DES DONNÉES
     ========================= */

  async function loadData(){
    if(!profile)return null;
    const owner=profile.id;
    let complete=true;

    const matchesResult=await sb
      .from('matches')
      .select('id,name,date,opponent,stadium,venue,competition,round_number,cup_round,season,closed,ticketing_opens_at,attendance_closes_at,match_starts_at,estimated_places,confirmed_tickets,ticket_allocation_closed')
      .order('date',{ascending:true});


    const attendanceResult=await sb
      .from('match_attendance')
      .select('match_id,answer,updated_at,ticket_requested_at,ticket_status')
      .eq('supporter_id',owner);


    const ticketsResult=await sb
      .from('tickets')
      .select('id,match_id,date,match,tribune,price')
      .eq('supporter_id',owner)
      .order('date',{ascending:false});


    if(matchesResult.error){
      console.error('Erreur lecture des matchs :',matchesResult.error);
      return null;
    }
    if(ticketsResult.error){
      console.error('Erreur lecture des billets :',ticketsResult.error);
      return null;
    }
  
    const paymentsResult=await sb
      .from('payments')
      .select('id,date,amount,note')
      .eq('supporter_id',owner)
      .order('date',{ascending:false});


    if(paymentsResult.error){
      console.error('Erreur lecture des paiements :',paymentsResult.error);
      return null;
    }


    if(attendanceResult.error){
      console.error('Erreur lecture des attributions :',attendanceResult.error);
      // Ne pas afficher de faux statuts en attente si la requête a échoué.
      return null;
    }

    const matches=matchesResult.data||[];
    const att=attendanceResult.data||[];
    const tickets=ticketsResult.data||[];
    const pays=paymentsResult.data||[];


    const ticketTotal=tickets.reduce(
      (s,t)=>s+Number(t.price||0),
      0
    );

    const paid=pays.reduce(
      (s,p)=>s+Number(p.amount||0),
      0
    );

    const remaining=Math.max(ticketTotal-paid,0);

    const attMap=Object.fromEntries(
      att.map(a=>[a.match_id,a.answer])
    );


    // Le registre des désistements est en lecture seule pour le supporter.
    const cancellationsResult=await sb.from('verts_ticket_cancellations')
      .select('attendance_id,match_id,ticket_id,cancelled_at').eq('supporter_id',owner);
    const cancellationsKnown=!cancellationsResult.error;
    if(!cancellationsKnown){complete=false;console.warn('Contrôle des désistements indisponible',cancellationsResult.error);}
    const cancellations=cancellationsKnown?(cancellationsResult.data||[]):[];
    for(const c of locallyConfirmedCancellations.values()){if(c.supporter_id===profile.id&&!cancellations.some(x=>x.match_id===c.match_id))cancellations.push(c);}
    let nextScheduled=null;
    try {const r=await sb.rpc('verts_supporter_next_match_v514');if(!r.error && Array.isArray(r.data))nextScheduled=r.data[0]||null;else complete=false;}
    catch(e){complete=false;console.warn('Aperçu de programmation indisponible');}
    // Historique personnel, y compris les matchs clôturés masqués par la RLS de matches.
    let pastMatches=[], pastMatchesKnown=false;
    try {
      const r=await sb.rpc('verts_supporter_match_history_v514');
      if(!r.error && Array.isArray(r.data)){pastMatches=r.data;pastMatchesKnown=true;}
      else{complete=false;console.warn('Historique complet indisponible',r.error);}
    } catch(e){complete=false;console.warn('Historique complet indisponible',e);}
    if(profile?.id!==owner)return null;
    appData={
      pastMatches, pastMatchesKnown,
      nextScheduled,
      cancellationsKnown, cancellations,
      matches,
      att,
      tickets,
      pays,
      ticketTotal,
      paid,
      remaining,
      attMap
    };


    if(currentPage !== 'chat' ||
       !document.getElementById('chatNavButton')){
      renderApp();
    }

    const chatOk=await refreshChatAccess();
    return {complete:complete&&chatOk===true};

  }


  /* =========================
     STRUCTURE DE L'APPLICATION
     ========================= */

  function renderApp(){
    const items=[['home','Accueil'],['matches','Matchs'],['tickets','Billets'],['accounts','Comptes'],['chat','Chat']];
    const nav=mobile=>items.map(([p,label])=>`<button type="button" class="nav-item" data-page="${p}" ${p==='chat'?(mobile?'id="chatNavButton"':'id="chatDesktopButton"')+' hidden':''} onclick="changePage('${p}')">${I(p==='more'?'profile':p)}<span>${label}</span>${p==='chat'&&mobile?'<span id="chatUnreadBadge" class="chat-unread-badge" hidden>0</span>':''}</button>`).join('');
    app.innerHTML=`<div class="shell"><aside class="side"><button class="brand" onclick="changePage('home')"><img src="logos-transparents/asset-logo-asse.png" alt=""><span><strong>LES COMPTES<br>DES VERTS</strong><small>ESPACE SUPPORTER</small></span></button><span class="eyebrow">Mon espace</span><nav class="nav">${nav(false)}</nav><div class="sidefoot">SAISON 2026 / 2027<br>Saint-Étienne · Loire<br><a href="credits-photos.html" target="_blank" rel="noopener">Crédits photos</a><br>V51.8</div></aside><div class="main"><header class="top"><span class="eyebrow">Saint-Étienne / 42</span><div class="mobile-brand"><img src="logos-transparents/asset-logo-asse.png" alt=""><span>LES COMPTES<br>DES VERTS<small>ESPACE SUPPORTER</small></span></div><div class="topright"><button class="ghost avatar" onclick="changePage('more')" aria-label="Mon profil">${esc((profile.name||'?').charAt(0).toUpperCase())}</button></div></header><main id="pageContent" class="v51-content"></main><footer class="footer"><span>LES COMPTES DES VERTS · V51.8</span><a href="credits-photos.html" target="_blank" rel="noopener">Crédits</a></footer></div></div><nav class="mobile-nav bottom-nav" aria-label="Navigation mobile">${nav(true)}</nav>`;
    renderPage(); updateChatNavigation();
  }
  const head=(tag,title,sub)=>`<div class="pagehead"><span class="eyebrow">${tag}</span><h1>${title}</h1><p>${sub}</p></div>`;
  const section=(title)=>`<div class="sectionhead"><h2>${title}</h2></div>`;
  const empty=(icon,title,sub)=>`<div class="panel empty-state"><span class="symbol">${I(icon)}</span><h2>${title}</h2><p>${sub}</p></div>`;
  const shortcut=(p,t,sub)=>`<button class="shortcut" onclick="changePage('${p}')"><span class="icobox">${I(p)}</span><span><b>${t}</b><small>${sub}</small></span>${I('arrow')}</button>`;
  const parisDate=(v,opts)=>{const d=new Date(v);return Number.isFinite(d.getTime())?new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',...opts}).format(d):'À confirmer';};
  const shortDate=m=>parisDate(m.match_starts_at||m.date+'T12:00:00',{weekday:'short',day:'numeric',month:'short',year:'numeric'});
  const hasKickoffTime=m=>!!m.match_starts_at&&Number.isFinite(new Date(m.match_starts_at).getTime());
  const kickoffTime=m=>hasKickoffTime(m)?parisDate(m.match_starts_at,{hour:'2-digit',minute:'2-digit'}):'À confirmer';
  const fullDate=v=>v?parisDate(v,{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'}):'À confirmer';
  const opponentImg=m=>{const logo=getTeamLogo(m.opponent);return logo?`<img src="${esc(logo)}" alt="${esc(m.opponent)}">`:`<span class="fallback-crest">${esc((m.opponent||'?').slice(0,3).toUpperCase())}</span>`;};
  function matchTeams(m,full){const c=getCompetitionPresentation(m);return `<div class="teams"><div class="team"><img src="logos-transparents/asset-logo-asse.png" alt="ASSE"><strong>ASSE</strong></div><div class="versus${hasKickoffTime(m)?'':' versus-date-only'}">${hasKickoffTime(m)?`<span>${esc(shortDate(m))}</span><b>${esc(kickoffTime(m))}</b>`:`<b class="fixture-date-main">${esc(m.date&&Number.isFinite(new Date(m.date+'T12:00:00').getTime())?parisDate(m.date+'T12:00:00',{day:'numeric',month:'short'}):'Date à confirmer')}</b><span class="fixture-time-note">Horaire à confirmer</span>`}${full&&c.round?`<span class="round-line">${esc(c.round)}</span>`:''}</div><div class="team">${opponentImg(m)}<strong>${esc(m.opponent||'À confirmer')}</strong></div></div><div class="venue">${I('pin')} ${esc(m.venue||m.stadium||'Stade à confirmer')}</div>`;}
  const competitionImg=m=>{const c=getCompetitionPresentation(m);return c.cup?`<span class="cup-competition-badge" aria-label="Coupe de France"><span class="cup-competition-emblem" aria-hidden="true"><img src="${c.logo}" alt=""></span><span class="cup-competition-label">COUPE<br>DE FRANCE</span></span>`:`<img src="${c.logo}" alt="${esc(c.name)}">`;};
  const isUpcoming=m=>!m.closed && getMatchStart(m)>new Date();
  const statusText=(m,preview=false)=>preview||registrationPending(m)?'À venir':isMatchRegistrationClosed(m)?'Inscriptions closes':'Inscriptions ouvertes';
  const coverStatus=(m,preview=false)=>`<span class="cover-status ${!preview&&!registrationPending(m)&&!isMatchRegistrationClosed(m)?'is-open':''}">${statusText(m,preview)}</span>`;


 window.changePage=function(page){

  if(page === 'chat' && !chatRooms.length){
    page = 'home';
  }

  if(currentPage === 'chat' && page !== 'chat'){
    leaveChatRoom();
  }

  if(page!=='matches') selectedHomeMatch=null;
  if(page==='matches' && currentPage!=='matches') {expandedMatchCards.clear();collapsedMatchCards.clear();}
  currentPage = page;

  renderPage();
  animatePage();

  window.scrollTo({
    top:0,
    behavior:'smooth'
  });
};

  window.changeMatchFilter=function(filter){
  if(window.matchFilter!==filter) {expandedMatchCards.clear();collapsedMatchCards.clear();selectedHomeMatch=null;}
  window.matchFilter=filter;
  renderPage();
};

  
  function renderPage(){

    const content=document.getElementById('pageContent');

    if(!content) return;
    document.body.dataset.matchMood='normal';
    content.dataset.page=currentPage;
    const avatar=document.querySelector('.topright .avatar');
    if(avatar){if(currentPage==='more')avatar.setAttribute('aria-current','page');else avatar.removeAttribute('aria-current');}

    document
      .querySelectorAll('.nav-item')
      .forEach(button=>{

        button.classList.toggle(
          'active',
          button.dataset.page===currentPage
        );

      });


    if(currentPage==='matches'){
      content.innerHTML=renderMatches();
      return;
    }

   if(currentPage==='chat'){
  renderChatPage();
  return;
}

    if(currentPage==='tickets'){content.innerHTML=renderTicket();return;}
    if(currentPage==='accounts'){
      content.innerHTML=renderAccounts();
      return;
    }


    if(currentPage==='more'){
      content.innerHTML=renderMore();
      bindMore();
      return;
    }


    content.innerHTML=renderHome();
    updateChatNavigation();
  }

  /* =========================
   MON BILLET
   ========================= */



function cancellationFor(m){return appData?.cancellations?.find(c=>c.match_id===m.id);}
function canCancelTicket(m){
  const a=appData?.att?.find(a=>a.match_id===m.id),deadline=getMatchDeadline(m);
  return !!(appData?.cancellationsKnown && !cancellationFor(m) && !m.closed && m.match_starts_at &&
    Date.now()<Date.parse(m.match_starts_at) && deadline && Date.now()>=deadline.getTime() &&
    a?.answer==='yes' && a.ticket_status==='assigned' && appData.tickets.filter(t=>t.match_id===m.id).length===1);
}
function ticketVisible(t){
  if(!appData?.cancellationsKnown || appData.cancellations.some(c=>c.ticket_id===t.id && c.match_id===t.match_id))return false;
  const m=appData.matches.find(m=>m.id===t.match_id);
  const a=appData.att.find(a=>a.match_id===t.match_id);
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  return !!(m && m.date>=today && (!a || (a.answer==='yes'&&a.ticket_status==='assigned')));
}
function renderTicket(){
  const {tickets,att,matches}=appData;
  const available=tickets.filter(t=>ticketVisible(t));
  const entries=matches.filter(m=>!cancellationFor(m)&& (available.some(t=>t.match_id===m.id)|| (isUpcoming(m)&&att.some(a=>a.match_id===m.id&&a.answer==='yes'&&a.ticket_status==='assigned'))));
  return head('Billetterie','Mes billets','Retrouve tes places attribuées et les informations du match.')+(entries.length?entries.flatMap(m=>{
    const ts=available.filter(t=>t.match_id===m.id);
    return (ts.length?ts:[null]).map(t=>`<div class="ticket-v2"><div class="tickethero"><div class="ticket-topline"><span>LES COMPTES DES VERTS / 42</span><span class="chip">ATTRIBUÉ</span></div><div class="ticketteams"><img src="logos-transparents/asset-logo-asse.png" alt="ASSE"><span>VS</span>${opponentImg(m)}</div><h2>${esc(m.name)}</h2><p>${esc(getCompetitionPresentation(m).name)} · ${esc(shortDate(m))}</p></div><div class="ticket-info"><div><small>Coup d’envoi</small><b>${esc(kickoffTime(m))}</b></div><div><small>Tribune</small><b>${esc(t?.tribune||'À confirmer')}</b></div><div class="full"><small>Stade</small><b>${esc(m.venue||m.stadium||'À confirmer')}</b></div><div><small>Supporter</small><b>${esc(profile.name)}</b></div><div><small>Montant</small><b>${t?fmt(t.price):'À confirmer'}</b></div></div><div class="ticket-stub"><div><strong>PLACE ATTRIBUÉE</strong><small>Récapitulatif — ne vaut pas titre d’entrée</small></div>${I('tickets')}</div></div>`);
  }).join(''):empty('tickets','Aucun billet à venir','Tes places apparaîtront ici dès leur attribution.'));
}

window.cancelMyTicket=async(matchId)=>{
  const m=appData?.matches.find(x=>x.id===matchId);
  if(!profile||!m||!canCancelTicket(m)||cancelBusy.has(matchId))return;
  if(!confirm('Annuler définitivement ta participation à '+m.name+' ? Tu perdras l’accès au billet et au chat.'))return;
  const user=profile.id; cancelBusy.add(matchId);renderPage();
  try{
    const r=await sb.rpc('verts_cancel_my_ticket_v514',{p_match_id:matchId});
    if(r.error)throw r.error;
    if(!r.data?.success)throw new Error('Annulation non confirmée par Supabase');
    if(profile?.id!==user)return;
    const t=appData.tickets.find(t=>t.match_id===matchId);
    const cancellation={match_id:matchId,supporter_id:user,ticket_id:t?.id,cancelled_at:r.data.cancelled_at};
    locallyConfirmedCancellations.set(user+':'+matchId,cancellation);
    if(!cancellationFor(m))appData.cancellations.push(cancellation);
    appData.attMap[matchId]='no';
    const a=appData.att.find(a=>a.match_id===matchId);if(a){a.answer='no';a.ticket_status='no_ticket';a.ticket_requested_at=null;}
    chatRooms=chatRooms.filter(x=>x.match_id!==matchId);chatUnread.delete(matchId);
    if(chatRoomId===matchId)leaveChatRoom();updateChatNavigation();renderPage();
    try{await refreshSupporterData();}catch(e){console.warn('Actualisation après annulation',e);}
  }catch(e){alert(e.code==='42501'?'Les annulations ne sont pas encore activées. Contacte le responsable.':'Annulation non confirmée : '+(e.message||'réessaie après actualisation.'));scheduleSupporterRefresh();}
  finally{cancelBusy.delete(matchId);if(profile?.id===user)renderPage();}
};

  /* =========================
     ACCUEIL
     ========================= */

  function getHomeMood(next){
    const today=parisDate(new Date(),{year:'numeric',month:'2-digit',day:'2-digit'});
    const sameDay=m=>getMatchStart(m)&&parisDate(getMatchStart(m),{year:'numeric',month:'2-digit',day:'2-digit'})===today;
    const todayMatch=appData.matches.find(m=>!m.closed&&sameDay(m));
    if(todayMatch)return {key:'matchday',title:'C’est jour',accent:'de match.',note:'Jour de match'};
    if(next&&!registrationPending(next)&&!isMatchRegistrationClosed(next))return {key:'open',title:'À toi de',accent:'jouer.',note:'Inscriptions ouvertes'};
    if(next&&!registrationPending(next)&&isMatchRegistrationClosed(next))return {key:'closed',title:'Tous au',accent:'Chaudron.',note:'Inscriptions terminées'};
    const yesterday=new Date(Date.now()-86400000);
    const prev=appData.pastMatches?.some(m=>parisDate(getMatchStart(m),{year:'numeric',month:'2-digit',day:'2-digit'})===parisDate(yesterday,{year:'numeric',month:'2-digit',day:'2-digit'}));
    if(prev)return {key:'after',title:'Toujours',accent:'en Vert.',note:''};
    return {key:'normal',title:'Au cœur du',accent:'Chaudron.',note:''};
  }
  function homeFeaturedChat(){
    return chatRooms.find(r=>r.match_id===appData?.matches?.filter(isUpcoming).sort((a,b)=>getMatchStart(a)-getMatchStart(b))[0]?.id)||chatRooms[0];
  }
  function renderHomeChatCard(){
    const room=homeFeaturedChat();if(!room)return '';
    const count=chatUnreadTotal();
    const preview=homeChatPreview?.owner===profile?.id&&homeChatPreview?.matchId===room.match_id&&Date.parse(room.expires_at)>Date.now()?homeChatPreview:null;
    const match=appData?.matches?.find(m=>m.id===room.match_id)||appData?.pastMatches?.find(m=>m.id===room.match_id)||(appData?.nextScheduled?.id===room.match_id?appData.nextScheduled:null);
    const date=match?` · ${shortDate(match)} à ${kickoffTime(match)}`:'';
    const copy=preview?.message?`<b>${esc(preview.name||'Supporter')} :</b> ${esc(preview.message)}`:preview?.loaded?'Aucun message pour le moment.':'Échange avec les supporters du match.';
    return `<div class="home-chat-heading"><span class="icobox">${I('chat')}</span><div class="home-chat-title"><b>Chat du match</b><span class="home-chat-count" id="homeChatUnreadBadge" ${count?'':'hidden'}>${count>99?'99+':count} ${count===1?'nouveau message':'nouveaux messages'}</span><small>${esc(room.match_name||'Conversation')}${esc(date)}${chatRooms.length>1?` · +${chatRooms.length-1} autre${chatRooms.length>2?'s':''}`:''}</small></div></div><div class="home-chat-bottom"><div class="home-chat-preview" aria-label="Dernier message">${copy}</div><button type="button" class="home-chat-open" onclick="changePage('chat')">Accéder au chat ${I('arrow')}</button></div>`;
  }
  // Un seul aperçu à la fois, uniquement pour une conversation autorisée.
  // Pas d'écriture ni de marquage comme lu depuis l'accueil.
  let homeChatPreview=null;
  let homeChatPreviewBusy=false;
  async function refreshHomeChatPreview(){
    if(currentPage!=='home'||!profile||homeChatPreviewBusy)return;
    const room=homeFeaturedChat(),owner=profile.id;
    if(!room){homeChatPreview=null;return;}
    const matchId=room.match_id,previous=homeChatPreview;
    if(previous?.owner===owner&&previous.matchId===matchId&&Date.now()-previous.checkedAt<30000)return;
    homeChatPreviewBusy=true;
    try{
      const {data,error}=await sb.from('match_chat_messages').select('id,supporter_id,message').eq('match_id',matchId).order('id',{ascending:false}).limit(1);
      if(error)throw error;
      if(profile?.id!==owner||!chatRooms.some(r=>r.match_id===matchId))return;
      const last=data?.[0];let name=last?.supporter_id===owner?'Moi':'Supporter';
      if(last&&last.supporter_id!==owner){
        if(previous?.owner===owner&&previous.matchId===matchId&&previous.sender===last.supporter_id)name=previous.name;
        else{
          try{const res=await sb.rpc('get_match_chat_participants',{p_match_id:matchId});if(!res.error)name=res.data?.find(p=>p.supporter_id===last.supporter_id)?.supporter_name||name;}catch{}
        }
      }
      if(profile?.id!==owner||!chatRooms.some(r=>r.match_id===matchId))return;
      homeChatPreview={owner,matchId,checkedAt:Date.now(),loaded:true,sender:last?.supporter_id,name,message:String(last?.message||'').replace(/\s+/g,' ').slice(0,200)};
    }catch{if(profile?.id===owner)homeChatPreview={owner,matchId,checkedAt:Date.now(),loaded:false};}
    finally{homeChatPreviewBusy=false;updateChatNavigation();}
  }
  function renderHome(){
    const next=nextHomeFixture();
    const balance=appData.ticketTotal-appData.paid;
    const mood=getHomeMood(next);
    document.body.dataset.matchMood=mood.key;
    return `<div class="hero"><div class="eyebrow season">Bonjour${profile.name?.trim()?` ${esc(profile.name.trim())}`:''}</div><h1>${mood.title}<br><em>${mood.accent}</em></h1>${mood.note?`<span class="match-mood-note">${mood.note}</span>`:''}</div><div class="layout"><section>${section('Prochain rendez-vous')}${next?renderHomeMatch(next):empty('matches','Aucun prochain match','Retrouve ici les prochaines rencontres.')}</section><section class="stack"><div>${section('Mon espace')}<div class="panel balance home-balance"><div class="home-balance-info"><div class="eyebrow">Mon compte</div><div class="amount">${fmt(Math.abs(balance))}</div><div class="sub">${balance>0?'Reste à payer':balance<0?'À me rembourser':'Compte à jour'}</div></div><div class="balancefoot"><button class="textbutton" onclick="changePage('accounts')" aria-label="Détails de mon compte">Détails →</button></div></div></div><div class="panel home-shortcuts" id="homeShortcuts">${shortcut('tickets','Mes billets','Retrouver mes places')}</div><div class="panel home-chat-card" id="homeChatShortcut" ${chatRooms.length?'':'hidden'}>${renderHomeChatCard()}</div></section></div>`;
  }

  /* =========================
     MATCHS
     ========================= */

  function getMatchDeadline(m){

  const value =
    m.attendance_closes_at ||
    m.ticketing_opens_at;

  return value ? new Date(value) : null;
}

function getMatchStart(m){

  if(m.match_starts_at){
    return new Date(m.match_starts_at);
  }

  return m.date
    ? new Date(m.date + 'T23:59:59')
    : null;
}

function isMatchRegistrationClosed(m){

  const now = new Date();
  const deadline = getMatchDeadline(m);
  const kickoff = getMatchStart(m);

  return (
    m.closed === true ||
    m.ticket_allocation_closed === true ||
    (deadline !== null && now >= deadline) ||
    (kickoff !== null && now >= kickoff)
  );
}

function getVisibleMatches(matches,attMap){

  return matches.filter(m => {

    const kickoff = getMatchStart(m);

    const passed =
      kickoff !== null &&
      new Date() >= kickoff;

    if(m.closed || passed){
      return attMap[m.id] === 'yes';
    }

    return true;

  });
}



  // L'historique ne contient que les réponses et billets du compte connecté.
  const pastMatch=m=>{const d=getMatchStart(m);return d!==null && Number.isFinite(d.getTime()) && d<=new Date();};
  function getPersonalHistory(){
    const {matches,att,tickets}=appData;
    const ownIds=new Set([...att.map(a=>a.match_id),...tickets.map(t=>t.match_id)].filter(Boolean));
    const all=new Map([...matches,...(appData.pastMatches||[])].filter(m=>pastMatch(m)&&ownIds.has(m.id)).map(m=>[m.id,m]));
    return [...all.values()].sort((a,b)=>getMatchStart(b)-getMatchStart(a));
  }
  function historicalResponse(m){
    const a=appData.att.find(x=>x.match_id===m.id), t=appData.tickets.find(x=>x.match_id===m.id);
    const box=(kind,title,detail,icon)=>`<div class="history-response ${kind}"><span class="choice-symbol">${I(icon)}</span><div><strong>${title}</strong><p>${esc(detail)}</p></div></div>`;
    if(cancellationFor(m))return box('history-absent','Billet annulé','Désistement enregistré.','tickets');
    if(a?.answer==='no')return box('history-absent','Absent','Tu avais indiqué ne pas pouvoir venir.','matches');
    if(a?.answer==='yes' && a.ticket_status==='assigned')return box('history-present','Billet enregistré',t?[t.tribune,fmt(t.price)].filter(Boolean).join(' · '):'Attribution enregistrée.','tickets');
    if(a?.answer==='yes')return box('history-neutral','Présence souhaitée',a.ticket_status==='no_ticket'?'Aucun billet attribué.':'Attribution non confirmée.','matches');
    if(t)return box('history-present','Billet enregistré',[t.tribune,fmt(t.price)].filter(Boolean).join(' · '),'tickets');
    return box('history-neutral','Réponse non disponible','Aucune présence confirmée.','matches');
  }
  function renderUnlinkedHistory(){
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    const old=appData.tickets.filter(t=>!t.match_id && /^\d{4}-\d{2}-\d{2}$/.test(t.date||'') && t.date<today).sort((a,b)=>b.date.localeCompare(a.date));
    return old.length?`<section class="history-legacy"><h2>Autres anciens billets</h2><p>Billets sans fiche match associée.</p>${old.map(t=>`<div class="history-response history-present"><span class="choice-symbol">${I('tickets')}</span><div><strong>${esc(t.match||'Billet de match')}</strong><p>${esc([parisDate(t.date+'T12:00:00',{day:'2-digit',month:'2-digit',year:'numeric'}),t.tribune,fmt(t.price)].filter(Boolean).join(' · '))}</p></div></div>`).join('')}</section>`:'';
  }
  function renderMatches(){
    const {matches}=appData;
    const filter=window.matchFilter||'upcoming', past=filter==='past';
    const visible=past?getPersonalHistory():matches.filter(isUpcoming);
    const featured=!past&&selectedHomeMatch?resolveSelectedHomeMatch():null;
    const extra=featured&&!visible.some(m=>m.id&&m.id===featured.id)?renderInformativeMatch(featured):'';
    const legacy=past?renderUnlinkedHistory():'';
    const notice=past&&appData.pastMatchesKnown===false?'<p class="history-notice" role="status">Historique complet indisponible. Les rencontres déjà accessibles restent affichées.</p>':'';
    return head('Calendrier · 2026/27','Les matchs',past?'Retrouve tes réponses et tes billets des anciens matchs.':'Réponds aux inscriptions lorsqu’elles sont ouvertes.')+`<div class="seg"><button class="${!past?'active':''}" onclick="changeMatchFilter('upcoming')">À venir</button><button class="${past?'active':''}" onclick="changeMatchFilter('past')">Historique</button><button onclick="openAsseCalendar()">Calendrier ASSE</button></div>`+notice+(visible.length||extra?`<div class="matches-grid">${extra}${visible.map(m=>renderMatchCard(m,past)).join('')}</div>`:legacy?'':past?empty('matches','Aucun ancien match disponible','Tes anciennes réponses et tes billets apparaîtront ici.'):empty('matches','Aucun match ouvert','Les rencontres apparaîtront ici à l’ouverture des inscriptions.'))+legacy;
  }



  // C10 : calendrier de saison local, complété par les horaires déjà chargés.
  const seasonCalendar=[["2026-08-08","Sochaux",false],["2026-08-14","Clermont",true],["2026-08-22","Grenoble",true],["2026-08-31","Dijon",false],["2026-09-05","Montpellier",true],["2026-09-12","Dunkerque",false],["2026-09-19","Metz",false],["2026-10-10","Rodez",true],["2026-10-17","Red Star",false],["2026-10-24","Nantes",true],["2026-10-31","Guingamp",false],["2026-11-07","Laval",true],["2026-11-21","Reims",false],["2026-12-05","Nancy",true],["2026-12-12","Pau",false],["2027-01-04","Annecy",false],["2027-01-16","Boulogne",true],["2027-01-23","Clermont",false],["2027-01-29","Dunkerque",true],["2027-02-05","Grenoble",false],["2027-02-12","Metz",true],["2027-02-19","Boulogne",false],["2027-02-26","Sochaux",true],["2027-03-05","Guingamp",true],["2027-03-12","Nantes",false],["2027-03-19","Red Star",true],["2027-04-02","Nancy",false],["2027-04-09","Annecy",true],["2027-04-16","Laval",false],["2027-04-23","Dijon",true],["2027-04-30","Montpellier",false],["2027-05-07","Reims",true],["2027-05-14","Rodez",false],["2027-05-22","Pau",true]];
  // Résultats transmis par l’administrateur (J1 à J11), score domicile – extérieur.
  const seasonResults=["0-3","3-1","4-0","2-3","3-1","2-1","2-2","2-0","0-1","1-0","3-0"];
  const calendarDay=value=>parisDate(value,{year:'numeric',month:'2-digit',day:'2-digit'}).split('/').reverse().join('-');
  // V51.7 : lecture groupée à l’ouverture du calendrier, aucune interrogation périodique.
  let managedCalendarCache=null;
  async function readManagedCalendar(){
    const r=await sb.from('verts_season_calendar').select('season,round_number,opponent,home,match_date,date_confirmed,kickoff_time,home_score,away_score,revision').eq('season','2026-2027').order('round_number');
    if(r.error)throw r.error;
    if(!Array.isArray(r.data)||r.data.length!==34||new Set(r.data.map(x=>Number(x.round_number))).size!==34)throw new Error('Calendrier incomplet');
    managedCalendarCache=r.data;return r.data;
  }
  // V51.8 : coupe indépendante des inscriptions et du championnat.
  let managedCupCache=null;
  async function readManagedCup(){
    const r=await sb.from('verts_cup_calendar').select('id,season,cup_round,opponent,venue_type,match_date,date_confirmed,kickoff_time,home_score,away_score,home_penalties,away_penalties,logo_png').eq('season','2026-2027').order('match_date');
    if(r.error)throw r.error;
    if(!Array.isArray(r.data))throw new Error('Coupe indisponible');
    managedCupCache=r.data;return r.data;
  }
  function validatedCupLogo(value){
    return typeof value==='string' && value.length<=65558 && /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(value) ? value : null;
  }
  function cupFixtures(data){
    return (data||[]).filter(r=>r.id&&r.opponent&&r.cup_round&&/^202[67]-\d\d-\d\d$/.test(r.match_date||'')).map(r=>{
      const time=r.date_confirmed&&/^([01]\d|2[0-3]):[0-5]\d(?::00)?$/.test(r.kickoff_time||'')?r.kickoff_time.slice(0,5):null;
      const result=r.home_score!=null&&r.away_score!=null?`${r.home_score}-${r.away_score}`+(r.home_penalties!=null&&r.away_penalties!=null?` (TAB ${r.home_penalties}-${r.away_penalties})`:''):null;
      return {cup:true,cupLogo:validatedCupLogo(r.logo_png),cupRound:r.cup_round,date:r.match_date,opponent:r.opponent,home:r.venue_type!=='away',neutral:r.venue_type==='neutral',round:0,source:null,dateConfirmed:!!r.date_confirmed,managedTime:time,result};
    });
  }
  function combinedCalendar(league,cup){return [...calendarFixtures(league),...cupFixtures(cup)].sort((a,b)=>a.date.localeCompare(b.date)||(a.managedTime||'99:99').localeCompare(b.managedTime||'99:99')||a.round-b.round);}
  function calendarFixtures(managedRows=null){
    const managed=new Map((managedRows||[]).map(r=>[Number(r.round_number),r]));
    const rows=seasonCalendar.map(([date,opponent,home],i)=>{
      const r=managed.get(i+1);
      if(!r||r.opponent!==opponent||r.home!==home||!/^202[67]-\d\d-\d\d$/.test(r.match_date||''))return {date,opponent,home,round:i+1,source:null,result:seasonResults[i]||null};
      const time=r.date_confirmed&&/^([01]\d|2[0-3]):[0-5]\d(?::00)?$/.test(r.kickoff_time||'')?r.kickoff_time.slice(0,5):null;
      return {date:r.match_date,opponent,home,round:i+1,source:null,dateConfirmed:!!r.date_confirmed,managedTime:time,result:r.home_score!=null&&r.away_score!=null?`${r.home_score}-${r.away_score}`:null};
    });
    // Les données publiées ont priorité, puis l’aperçu programmé, puis l’historique.
    const available=new Map();
    for(const m of [...(appData?.matches||[]),appData?.nextScheduled,...(appData?.pastMatches||[])]){
      if(m?.id && !/coupe/i.test(m.competition||'') && !available.has(m.id))available.set(m.id,m);
    }
    const visibleIds=new Set((appData?.matches||[]).map(m=>m.id));
    for(const m of available.values()){
      if(m.season && !/^2026\s*[-/]\s*(?:20)?27$/.test(String(m.season).trim()))continue;
      const start=getMatchStart(m);
      if(!start||!Number.isFinite(start.getTime()))continue;
      const date=m.match_starts_at?calendarDay(start):m.date;
      if(!/^202[67]-\d\d-\d\d$/.test(date||''))continue;
      const logo=getTeamLogo(m.opponent||'');
      if(!logo)continue;
      const home=explicitHome(m),round=Number(m.round_number);
      const candidates=rows.filter(r=>getTeamLogo(r.opponent)===logo&&(home===null||r.home===home));
      // Une journée renseignée doit correspondre à l’adversaire ET au lieu.
      // Sans journée : lieu explicite obligatoire ; pas d’association à une autre manche.
      const row=Number.isInteger(round)&&round>0?candidates.find(r=>r.round===round):home!==null&&candidates.length===1?candidates[0]:null;
      if(!row||row.source)continue;
      if(hasKickoffTime(m)||!row.dateConfirmed){row.date=date;if(hasKickoffTime(m))row.dateConfirmed=true;}
      row.source=m;row.published=visibleIds.has(m.id);
    }
    return rows.sort((a,b)=>a.date.localeCompare(b.date)||a.round-b.round);
  }
  // C11 : prochain match à domicile, sans créer de rencontre ni de notification.
  function explicitHome(m){
    const name=String(m.name||'').trim();
    const sides=name.split(/\s+[–—-]\s+|\s+vs\.?\s+/i);
    const asse=v=>/^(?:asse|as\s+saint[ -]étienne|as\s+saint[ -]etienne|saint[ -]étienne|saint[ -]etienne)$/i.test(v.trim());
    if(sides.length===2){if(asse(sides[0]))return true;if(asse(sides[1]))return false;}
    if(/geoffroy[ -]guichard/i.test(String(m.venue||m.stadium||'')))return true;
    return null;
  }
  function nextHomeFixture(){
    const today=calendarDay(new Date());
    const rows=calendarFixtures();
    const homeById=new Map(rows.filter(r=>r.source).map(r=>[r.source.id,r.home]));
    const published=appData.matches.filter(m=>!m.closed && getMatchStart(m) && calendarDay(getMatchStart(m))>=today).map(m=>({...m,preview:false}));
    const preview=appData.nextScheduled;
    const known=[...published,...(preview&&!preview.closed&&getMatchStart(preview)&&calendarDay(getMatchStart(preview))>=today&&!published.some(m=>m.id===preview.id)?[{...preview,preview:true}]:[])];
    const atHome=known.filter(m=> (homeById.get(m.id)??explicitHome(m))===true).sort((a,b)=>getMatchStart(a)-getMatchStart(b));
    if(atHome.length)return atHome[0];
    const row=rows.find(r=>r.home && r.date>=today && !r.source?.closed && (!r.source?.match_starts_at || calendarDay(getMatchStart(r.source))>=today));
    if(!row)return null;
    return {opponent:row.opponent,name:'ASSE – '+row.opponent,date:row.date,round_number:row.round,competition:'Ligue 2',venue:'Stade Geoffroy-Guichard',preview:true,calendarOnly:true};
  }
  window.openAsseCalendar=function(){
    if(document.getElementById('asse-calendar-modal'))return;
    const modal=document.createElement('dialog');
    modal.id='asse-calendar-modal';modal.className='asse-calendar-v10';
    modal.setAttribute('aria-labelledby','calendar-title');
    modal.innerHTML=`<div class="calendar-head"><div class="calendar-grip"></div><div class="calendar-heading"><div><span class="calendar-kicker">Ligue 2 BKT · Coupe de France · Saison 2026-2027</span><h2 id="calendar-title">Calendrier ASSE</h2></div><button type="button" class="calendar-close" aria-label="Fermer le calendrier">${chatIcon('<path d="m6 6 12 12M18 6 6 18"/>')}</button></div><div class="calendar-tabs" role="group" aria-label="Affichage du calendrier"><button type="button" data-calendar-view="upcoming" aria-pressed="true">À venir</button><button type="button" data-calendar-view="all" aria-pressed="false">Saison</button><button type="button" data-calendar-view="poster" aria-pressed="false">Affiche</button></div></div><div class="calendar-scroll" tabindex="0" aria-label="Rencontres du calendrier"></div>`;
    document.body.appendChild(modal);
    const scroll=modal.querySelector('.calendar-scroll');
    const previousFocus=document.activeElement;
    const oldOverflow=document.body.style.overflow;
    let rows=combinedCalendar(managedCalendarCache,managedCupCache),status='Actualisation du calendrier…',currentView='upcoming';
    const now=new Date(),today=calendarDay(now),localTime=parisDate(now,{hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    const future=r=>!r.result&&(r.date>today||(r.date===today&&(hasKickoffTime(r.source||{})?new Date(r.source.match_starts_at)>now:!r.managedTime||r.managedTime>localTime)));
    function draw(view){
      currentView=view;const upcoming=rows.filter(future),next=upcoming[0];
      modal.querySelectorAll('[data-calendar-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.calendarView===view)));
      if(view==='poster'){
        scroll.innerHTML=`<div class="calendar-poster"><a href="ASSE%2026-27.png" target="_blank" rel="noopener"><img src="ASSE%2026-27.png" alt="Calendrier ASSE saison 2026-2027"></a><p>Affiche officielle du championnat uniquement. Appuie dessus pour l’ouvrir en grand.</p></div>`;
      }else{
        const selected=view==='all'?rows:upcoming;
        let lastMonth='';
        const list=selected.map(r=>{
          const month=r.date.slice(0,7),day=new Date(r.date+'T12:00:00+01:00');
          const group=month!==lastMonth?`<h3 class="calendar-month">${esc(parisDate(day,{month:'long',year:'numeric'}))}</h3>`:'';lastMonth=month;
          const isNext=r===next,past=!future(r),logo=(r.cup&&r.cupLogo)||getTeamLogo(r.opponent);
          const time=hasKickoffTime(r.source||{})?kickoffTime(r.source):r.managedTime||'Horaire à confirmer';
          const venue=r.neutral?'Terrain neutre':r.home?'Domicile':'Extérieur';
          const canOpen=r.published&&r.source&&isUpcoming(r.source);
          return `${group}<article class="calendar-row ${isNext?'calendar-next':''} ${past?'calendar-past':''} ${r.cup?'calendar-cup':''}">${isNext?`<div class="calendar-next-label">${hasKickoffTime(r.source||{})||r.dateConfirmed?'Prochain match':'Prochain match prévisionnel'}</div>`:''}${r.cup?'<div class="calendar-cup-banner"><img src="logos-transparents/coupe-de-france.png" alt=""> COUPE DE FRANCE</div>':''}<div class="calendar-row-main"><div class="calendar-date"><span>${esc(parisDate(day,{weekday:'short'}))}</span><b>${r.date.slice(8)}</b><small>${esc(parisDate(day,{month:'short'}))}</small></div><div class="calendar-crest">${logo?`<img src="${esc(logo)}" alt="" loading="lazy">`:(r.cup?`<span class="calendar-cup-initials">${esc(r.opponent.slice(0,3).toUpperCase())}</span>`:'')}</div><div class="calendar-match-copy"><strong>${esc(r.home?'ASSE – '+r.opponent:r.opponent+' – ASSE')}</strong><span class="calendar-leg">${r.cup?esc(r.cupRound):`J${r.round}`} · <b class="${r.home?'calendar-home':'calendar-away'}">${venue}</b></span><small>${esc(time)}${r.source||r.dateConfirmed?'':' · Date indicative'}${past?' · '+(r.result?'Résultat : '+esc(r.result):'Résultat non renseigné'):''}</small></div>${canOpen?`<button class="calendar-match-open" type="button" data-match-index="${rows.indexOf(r)}" aria-label="Voir la fiche ${esc(r.opponent)}">${I('arrow')}</button>`:''}</div></article>`;
        }).join('');
        scroll.innerHTML=`<p class="calendar-note">${view==='all'?`34 journées de championnat · ${rows.filter(r=>r.cup).length} rencontre(s) de Coupe de France.`:'Retrouve les prochaines rencontres, dans l’ordre.'} Les dates de saison sont indicatives tant qu’elles ne sont pas confirmées dans l’application. Les résultats sont affichés lorsqu’ils sont renseignés. ${esc(status)}</p>${list||`<p class="calendar-empty">${rows.length&&today>rows[rows.length-1].date?'La saison 2026-2027 est terminée. Retrouve toutes les rencontres dans l’onglet « Saison ».':'Aucune rencontre à venir pour le moment. Consulte l’onglet « Saison » pour retrouver le calendrier complet.'}</p>`}`;
        scroll.querySelectorAll('[data-match-index]').forEach(b=>b.onclick=()=>{const r=rows[Number(b.dataset.matchIndex)];if(r?.source&&r.published){modal.close();window.openFeaturedMatch(r.source.id);}});
      }
      scroll.scrollTop=0;
    }
    modal.querySelectorAll('[data-calendar-view]').forEach(b=>b.onclick=()=>draw(b.dataset.calendarView));
    modal.querySelector('.calendar-close').onclick=()=>modal.close();
    modal.addEventListener('click',e=>{if(e.target===modal){const r=modal.getBoundingClientRect();if(e.clientY<r.top||e.clientY>r.bottom||e.clientX<r.left||e.clientX>r.right)modal.close();}});
    modal.addEventListener('close',()=>{document.body.style.overflow=oldOverflow;modal.remove();if(previousFocus?.isConnected)previousFocus.focus();},{once:true});
    draw('upcoming');modal.showModal();document.body.style.overflow='hidden';
    Promise.allSettled([readManagedCalendar(),readManagedCup()]).then(([league,cup])=>{if(!modal.isConnected)return;rows=combinedCalendar(managedCalendarCache,managedCupCache);status=league.status==='fulfilled'&&cup.status==='fulfilled'?'Calendrier actualisé.':[league.status==='rejected'?'Championnat : actualisation indisponible (données de référence ou dernières données).':'',cup.status==='rejected'?'Coupe : actualisation indisponible'+(managedCupCache?' (dernières données).':'.'):''].filter(Boolean).join(' ');const top=scroll.scrollTop;draw(currentView);scroll.scrollTop=top;});
  };
  window.closeAsseCalendar=function(){document.getElementById('asse-calendar-modal')?.close();};

function getTeamLogo(teamName){

  const name=(teamName||'').toLowerCase();

  const logos={
    'clermont':'logos-transparents/clermont-foot.png',
    'grenoble':'logos-transparents/logo-grenoble.png',
    'montpellier':'logos-transparents/logo-montpelier.png',
    'montpelier':'logos-transparents/logo-montpelier.png',
    'rodez':'logos-transparents/rodez-logo.png',
    'nantes':'logos-transparents/Nantes-Logo.png',
    'laval':'logos-transparents/logo-stade-lavallois.png',
    'nancy':'logos-transparents/logo-as-nancy.png',
    'boulogne':'logos-transparents/logo-boulogne.png',
    'dunkerque':'logos-transparents/logo-Dunkerque.png',
    'metz':'logos-transparents/fc-metz-logo.png',
    'sochaux':'logos-transparents/sochaux-logo.png',
    'guingamp':'logos-transparents/guingamp-logo.png',
    'red star':'logos-transparents/Red-Star-FC-logo.png',
    'annecy':'logos-transparents/Logo-Annecy-foot.png',
    'dijon':'logos-transparents/dijon-logo.png',
    'reims':'logos-transparents/Stade-de-Reims-logo.png',
    'pau':'logos-transparents/logo-pau.png',
    'villefranche':'logos-transparents/villefranche-beaujolais.png'
  };

  for(const key in logos){
    if(name.includes(key)){
      return logos[key];
    }
  }

  return '';
}

  // Présentation commune aux cartes de l'accueil et de « Mes matchs ».
  // Les valeurs de la journée et du tour viennent directement de Supabase.
  function getCompetitionPresentation(m){
    const cup=String(m.competition||'').toLowerCase().includes('coupe');
    const rawRound=cup?String(m.cup_round||'').trim():'';
    const round=cup
      ? (/^[1-8]$/.test(rawRound)
    ? `${rawRound}${rawRound === '1' ? 'er' : 'e'} tour`
    : rawRound)
      : Number.isInteger(Number(m.round_number)) && Number(m.round_number)>0
        ? 'Journée '+Number(m.round_number)
        : '';
    return {
      cup,
      logo:cup?'logos-transparents/coupe-de-france.png':'logos-transparents/asset-logo-ligue2-transparent.png',
      name:cup?'Coupe de France':'Ligue 2 BKT',
      round
    };
  }

  function renderMatchVisual(m){
    const comp=getCompetitionPresentation(m);
    const opponent=m.opponent||'Adversaire à confirmer';
    const opponentLogo=getTeamLogo(opponent);
    const date=m.match_starts_at
      ? new Date(m.match_starts_at)
      : m.date?new Date(m.date+'T12:00:00'):null;
    const dateValid=date && !Number.isNaN(date.getTime());
    const dateText=dateValid?new Intl.DateTimeFormat('fr-FR',{
      timeZone:'Europe/Paris',weekday:'long',day:'numeric',month:'long',year:'numeric'
    }).format(date):'Date à confirmer';
    const timeText=m.match_starts_at&&dateValid?new Intl.DateTimeFormat('fr-FR',{
      timeZone:'Europe/Paris',hour:'2-digit',minute:'2-digit'
    }).format(date):'Heure à confirmer';
    const venue=m.venue||m.stadium||'Stade à confirmer';
    return `
      <div class="verts-match-visual ${comp.cup?'is-cup':'is-ligue'}">
        <div class="verts-match-cover">
         <div class="verts-match-competition-header">
  <div class="verts-match-competition-logo">
    <img src="${comp.logo}" alt="${esc(comp.name)}" loading="lazy">
  </div>
  
</div>
        </div>
        <div class="verts-match-body">
          <div class="verts-match-lineup">
            <div class="verts-match-side">
              <img src="logos-transparents/LogoASSE.png" alt="AS Saint-Étienne" loading="lazy">
              <strong>ASSE</strong>
            </div>
            <div class="verts-match-meta">
              <div class="verts-match-date">${esc(dateText)}</div>
              ${comp.round ? `<span class="verts-match-round">${esc(comp.round)}</span>` : ''}
              <div class="verts-match-time">${esc(timeText)}</div>
              <div class="verts-match-venue">${esc(venue)}</div>
            </div>
            <div class="verts-match-side">
              ${opponentLogo?`<img src="${esc(opponentLogo)}" alt="${esc(opponent)}" loading="lazy">`:'<span class="verts-match-logo-placeholder">⚽</span>'}
              <strong>${esc(opponent)}</strong>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  function isGreenAngelsAnniversary(m){
    return /metz/i.test(String(m.opponent||'')) && (m.date==='2027-02-13'||(m.calendarOnly&&m.round_number===21)||parisDate(m.match_starts_at,{year:'numeric',month:'2-digit',day:'2-digit'})==='13/02/2027');
  }
  const anniversaryTitle=m=>isGreenAngelsAnniversary(m)?'<span class="ga-anniversary-title"><small>Anniversaire des</small><strong>GREEN ANGELS</strong></span>':'';
  let selectedHomeMatch=null;
  function registrationOpening(m){
    const scheduled=appData?.nextScheduled;
    const same=scheduled&&m.id&&String(scheduled.id)===String(m.id);
    const value=m.registration_opens_at||(same?scheduled.registration_opens_at:null);
    return value&&Number.isFinite(new Date(value).getTime())?value:null;
  }
  const registrationPending=m=>{
    if(m.preview||m.calendarOnly)return true;
    if(isMatchRegistrationClosed(m))return false;
    const opens=registrationOpening(m);
    return !!opens&&new Date(opens)>new Date();
  };
  function resolveSelectedHomeMatch(){
    const ref=selectedHomeMatch;
    if(!ref)return null;
    const next=nextHomeFixture();
    const same=m=>m&&((ref.id&&m.id===ref.id)||(ref.round_number&&Number(m.round_number)===Number(ref.round_number)&&getTeamLogo(m.opponent)===getTeamLogo(ref.opponent)&&explicitHome(m)===true));
    const published=appData.matches.find(same);
    if(published)return {...published,preview:false};
    if(same(next))return next;
    const scheduled=appData.nextScheduled;
    if(same(scheduled))return {...scheduled,preview:true};
    return ref;
  }
  function renderInformativeMatch(m){
    const pending=m.preview||registrationPending(m);
    return `<article data-home-detail="true" class="panel match full-match ${isGreenAngelsAnniversary(m)?'ga-anniversary':''}"><div class="fixture-cover">${competitionImg(m)}${anniversaryTitle(m)}${m.calendarOnly?'<span class="cover-status">Date indicative</span>':coverStatus(m,pending)}</div>${matchTeams(m,true)}<div class="response-panel"><div class="choice-confirm"><strong>${pending?'Inscriptions à venir':'Informations du match'}</strong><p>${pending?'Ouverture des inscriptions : '+esc(fullDate(registrationOpening(m))):'La période des inscriptions est terminée.'}</p>${pending&&m.attendance_closes_at?`<p>Clôture des inscriptions : ${esc(fullDate(m.attendance_closes_at))}</p>`:''}</div></div></article>`;
  }
  window.openFeaturedMatch=function(id){window.matchFilter='upcoming';changePage('matches');selectedHomeMatch=null;collapsedMatchCards.delete(id);expandedMatchCards.add(id);renderPage();};
  window.openHomeMatch=function(){
    const m=nextHomeFixture();if(!m)return;
    window.matchFilter='upcoming';
    changePage('matches');
    selectedHomeMatch=m;
    if(m.id){collapsedMatchCards.delete(m.id);expandedMatchCards.add(m.id);}
    renderPage();
    const target=[...document.querySelectorAll('[data-fixture-id]')].find(el=>el.dataset.fixtureId===String(m.id))||document.querySelector('[data-home-detail]');
    target?.scrollIntoView({block:'start',behavior:'smooth'});
  };
  function renderHomeMatch(m){
    const pending=!!(m.calendarOnly||m.preview||registrationPending(m));
    const opened=!pending&&!isMatchRegistrationClosed(m);
    const label=opened?(appData.attMap[m.id]?'Voir ma réponse':'S’inscrire au match'):'Afficher le match';
    return `<article class="panel match home-fixture ${isGreenAngelsAnniversary(m)?'ga-anniversary':''}"><div class="home-photo"><div class="home-fixture-top">${competitionImg(m)}${anniversaryTitle(m)}${m.calendarOnly?'<span class="cover-status">Date indicative</span>':coverStatus(m,pending)}</div>${matchTeams(m,false)}</div><div class="matchfoot ${opened?'':'pre'}"><div class="opening-icon">${I('matches')}</div><small>${pending?'Ouverture des inscriptions':opened?'Clôture des inscriptions':'Inscriptions terminées'}<b>${m.calendarOnly?'À confirmer':esc(fullDate(pending?registrationOpening(m):getMatchDeadline(m)))}</b></small>${pending?'':`<button type="button" class="primary home-fixture-action${opened?'':' fixture-action-view'}" onclick="openHomeMatch()">${label} ${I('arrow')}</button>`}</div></article>`;
  }

  window.editMatchChoice = function(matchId) {
  window.editingMatchChoice = matchId;
  renderPage();
};

window.cancelMatchChoiceEdit = function() {
  window.editingMatchChoice = null;
  renderPage();
};

  const expandedMatchCards = new Set();
  const collapsedMatchCards = new Set();

window.toggleMatchCard = function(matchId) {
  const historical=window.matchFilter==='past';
  const open=historical?expandedMatchCards.has(matchId):!collapsedMatchCards.has(matchId);
  if(open){expandedMatchCards.delete(matchId);collapsedMatchCards.add(matchId);}
  else{collapsedMatchCards.delete(matchId);expandedMatchCards.add(matchId);}
  renderPage();
};

  function renderMatchCard(m,historical=false){
    const id=esc(m.id), answer=appData.attMap[m.id],attendance=appData.att.find(a=>a.match_id===m.id), ticket=appData.tickets.find(t=>t.match_id===m.id);
    const pending=registrationPending(m), expired=isMatchRegistrationClosed(m), assigned=attendance?.ticket_status==='assigned'&&answer==='yes';
    if(historical?!expandedMatchCards.has(m.id):collapsedMatchCards.has(m.id))return `<article data-fixture-id="${id}" class="panel match full-match ${isGreenAngelsAnniversary(m)?'ga-anniversary':''}"><button class="fixture-summary" onclick="toggleMatchCard('${id}')" aria-expanded="false" aria-label="${esc('Développer ASSE – '+(m.opponent||'adversaire'))}"><img src="logos-transparents/asset-logo-asse.png" alt="ASSE">${opponentImg(m)}<span>${esc(shortDate(m))} · ${esc(kickoffTime(m))}</span><span class="fixture-toggle-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M5 12h14M12 5v14"/></svg></span></button></article>`;
    let response;
    if(historical){response=historicalResponse(m);}
    else if(cancellationFor(m)){response=`<div class="cancelled-status"><strong>Billet annulé</strong><p>Ton désistement a été enregistré.</p></div>`;}
    else if(pending&&!assigned){response=`<div class="choice-confirm"><strong>Inscriptions à venir</strong><p>Ouverture des inscriptions : ${esc(fullDate(registrationOpening(m)))}</p></div>`;}
    else if(!expired&&!assigned){response=`<span class="response-badge ${answer==='no'?'absent':''}">${answer==='yes'?'Présent':answer==='no'?'Absent':'Ta réponse'}</span>${answer&&window.editingMatchChoice!==m.id?`<div class="choice-confirm"><span class="choice-symbol">${I(answer==='yes'?'check':'matches')}</span><strong>${answer==='yes'?'Je serai présent !':'Je ne pourrai pas venir'}</strong><p>Ta réponse a bien été enregistrée.</p><button class="secondary" onclick="editMatchChoice('${id}')">Modifier mon choix</button></div>`:`<div class="choice-actions"><button class="primary" onclick="answer('${id}','yes')">${I('check')} Je veux y aller</button><button class="secondary" onclick="answer('${id}','no')">Je ne peux pas y aller</button></div>${answer?'<button class="textbutton" onclick="cancelMatchChoiceEdit()">Annuler la modification</button>':''}`}<div class="choice-deadline">Réponse jusqu’au ${esc(fullDate(getMatchDeadline(m)))}</div>`;}
    else if(assigned||(ticket&&!attendance)){response=`<div class="ticket-confirm"><span class="choice-symbol">${I('tickets')}</span><div><strong>${assigned?'Billet attribué':'Billet enregistré'}</strong><p>${ticket?esc(ticket.tribune||'Tribune à confirmer')+' · '+fmt(ticket.price):'Ta place est confirmée.'}</p></div></div>${canCancelTicket(m)?`<div class="cancel-area"><button class="cancel-ticket" ${cancelBusy.has(m.id)?'disabled':''} onclick="cancelMyTicket('${id}')">${cancelBusy.has(m.id)?'Annulation en cours…':'Annuler mon billet'}</button></div>`:''}`;}
    else {response=`<div class="choice-confirm"><strong>${answer==='yes'?(attendance?.ticket_status==='no_ticket'?'Aucun billet disponible':'Billet en attente'):'Inscriptions terminées'}</strong><p>${answer==='no'?'Tu as indiqué que tu ne pouvais pas venir.':answer==='yes'?'Consulte ici le statut de ta demande.':'La période des inscriptions est terminée.'}</p></div>`;}
    return `<article data-fixture-id="${id}" class="panel match full-match ${isGreenAngelsAnniversary(m)?'ga-anniversary':''}"><div class="fixture-cover">${competitionImg(m)}${anniversaryTitle(m)}${historical?'<span class="cover-status">Match passé</span>':coverStatus(m,pending)}<button class="collapse-fixture" onclick="toggleMatchCard('${id}')" aria-expanded="true" aria-label="Réduire la carte"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg></button></div>${matchTeams(m,true)}<div class="response-panel">${response}</div></article>`;
  }

  /* =========================
     COMPTES
     ========================= */

  let ledgerFilter='all';
  window.filterHistory=function(type){ledgerFilter=type;renderPage();};
  function renderAccounts(){
    const {tickets,pays,ticketTotal,paid}=appData,balance=ticketTotal-paid;
    const frDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d||'')?d.split('-').reverse().join('/'):d||'';
    const history=[...tickets.map(t=>({type:'ticket',title:t.match||'Billet de match',date:t.date||'',sub:[frDate(t.date),t.tribune].filter(Boolean).join(' · '),amount:Number(t.price||0)})),...pays.map(p=>({type:'payment',title:p.note||'Paiement',date:p.date||'',sub:frDate(p.date),amount:-Number(p.amount||0)}))].sort((a,b)=>b.date.localeCompare(a.date));
    const filtered=history.filter(t=>ledgerFilter==='all'||t.type===ledgerFilter);
    const state=balance>0?'Reste à payer':balance<0?'À me rembourser':'Compte à jour';
    const tone=balance>0?'due':balance<0?'credit':'settled';
    return head('Mon espace financier','Mes comptes','Tes billets et tes remboursements.')+`<div class="finance-grid finance-v516"><div class="finance-overview"><section class="finance-wallet ${tone}"><div class="wallet-top"><span class="eyebrow">Mon solde</span><span class="wallet-icon">${I('accounts')}</span></div><div class="total">${fmt(Math.abs(balance))}</div><span class="wallet-status">${I(balance===0?'check':'accounts')} ${state}</span></section><div class="finance-summary"><div><span class="summary-icon cost">${I('tickets')}</span><small>Dépenses · billets</small><b>${fmt(ticketTotal)}</b></div><div><span class="summary-icon paid">${I('check')}</span><small>Remboursements</small><b class="paid">${fmt(paid)}</b></div></div></div><section class="ledger"><div class="ledgerhead"><div class="ledger-title"><h2>Mes opérations</h2><span>${filtered.length} opération${filtered.length!==1?'s':''}</span></div><div class="seg" aria-label="Filtrer les opérations">${[['all','Tout'],['ticket','Billets'],['payment','Paiements']].map(([k,t])=>`<button onclick="filterHistory('${k}')" aria-pressed="${ledgerFilter===k}" class="${ledgerFilter===k?'active':''}">${t}</button>`).join('')}</div></div><div class="ledger-list">${filtered.map(t=>`<div class="transaction"><span class="tx-icon ${t.type==='ticket'?'cost':''}">${I(t.type==='ticket'?'tickets':'check')}</span><div class="grow"><b>${esc(t.title)}</b><small>${esc(t.sub)}</small></div><div class="tx-value"><span class="sum ${t.type==='payment'?'paid':''}">${t.amount<0?'− ':'+ '}${fmt(Math.abs(t.amount))}</span><small>${t.type==='payment'?'Paiement':'Billet'}</small></div></div>`).join('')||'<div class="empty">Aucune opération enregistrée.</div>'}</div></section></div>`;
  }


  /* =========================
     PLUS
     ========================= */

  function renderMore(){
    const row=(icon,title,sub,attrs,extra='')=>`<button type="button" class="more-row ${extra}" ${attrs}><span class="profile-action-icon">${I(icon)}</span><span class="profile-action-copy"><strong>${title}</strong><small>${sub}</small></span><span class="profile-chevron" aria-hidden="true">›</span></button>`;
    return head('Mon espace','Mon profil','Gère ton compte et tes préférences.')+`
      <div class="profile-layout">
        <section class="profile-card" aria-label="Mon compte">
          <div class="profile-avatar">${esc((profile.name||'?').charAt(0).toUpperCase())}</div>
          <div class="profile-identity"><strong>${esc(profile.name)}</strong><span>${esc(profile.email||'')}</span><small>ESPACE SUPPORTER</small></div>
        </section>
        <section class="profile-group"><h2>Mon espace</h2><div class="more-list">
          ${row('matches','Mes matchs','Retrouver mes réponses et mon historique',`onclick="changePage('matches')"`)}
          ${row('accounts','Mes comptes','Consulter mes opérations',`onclick="changePage('accounts')"`)}
        </div></section>
        <section class="profile-group"><h2>Application</h2><div class="more-list">
          ${row('bell','Activer les notifications','Recevoir les alertes sur cet appareil','id="enableNotifications"')}
          ${row('refresh','Actualiser mes données','Synchroniser avec le serveur','id="refreshData"')}
          ${row('download','Installer l’application','Ajouter à mon écran d’accueil','id="profileInstall" hidden')}
        </div></section>
        <section class="profile-group"><h2>Session</h2><div class="more-list">
          ${row('logout','Déconnexion','Quitter mon espace privé','id="logout"','logout-row')}
        </div></section>
      </div>`;
  }

  function bindMore(){
    window.syncProfileInstall?.();
    const install=document.getElementById("profileInstall");
    if(install) install.onclick=()=>document.getElementById("installApp")?.click();

    const notifications=document.getElementById('enableNotifications');

if(notifications){
  notifications.onclick=async()=>{
    const permission=await Notification.requestPermission();
    if(permission!=='granted') return alert('Les notifications ne sont pas autorisées sur cet appareil.');
    const registration=await navigator.serviceWorker.ready;
    let subscription=await registration.pushManager.getSubscription();
    if(!subscription){
      subscription=await registration.pushManager.subscribe({
        userVisibleOnly:true,
        applicationServerKey:urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
      });
    }
    
    const json=subscription.toJSON();
    const existing=await sb.from('push_subscriptions').select('id').eq('supporter_id',profile.id).eq('endpoint',subscription.endpoint).maybeSingle();
    const pushData={
      supporter_id:profile.id,
      endpoint:subscription.endpoint,
      p256dh:json.keys?.p256dh,
      auth:json.keys?.auth,
      user_agent:navigator.userAgent,
      updated_at:new Date().toISOString()
    
  };

    let saveResult;
    if(existing.data){
      saveResult=await sb.from('push_subscriptions').update(pushData).eq('id',existing.data.id);
    }else{
      saveResult=await sb.from('push_subscriptions').insert(pushData);
    }
    if(saveResult.error) return alert('Impossible d’activer les notifications. Réessaie dans quelques instants.');
    alert('Notifications activées avec succès 💚');
      
  };
  }
    
    const refresh=document.getElementById('refreshData');

    if(refresh){

      refresh.onclick=manualRefresh;
      updateManualRefreshUI();
    }


    const logout=document.getElementById('logout');

    if(logout){

      logout.onclick=async()=>{

        await sb.auth.signOut();

        if(attendanceChannel){sb.removeChannel(attendanceChannel);attendanceChannel=null;}
        clearTimeout(attendanceRefreshTimer);
        leaveChatRoom();chatRooms=[];chatUnread.clear();homeChatPreview=null;
        locallyConfirmedCancellations.clear();
        profile=null;
        manualRefreshState=null;
        appData=null;
        selectedHomeMatch=null;
        currentPage='home';

        login();
      };
    }
  }



  /* =========================
     RÉPONSES AUX MATCHS
     ========================= */

  window.answer=async(matchId,answer)=>{

    const match = appData?.matches?.find(
  m => m.id === matchId
);

if(!profile || !match){
  return;
}

if(answer !== 'yes' && answer !== 'no'){
  return;
}

if(registrationPending(match)){alert('Les inscriptions ne sont pas encore ouvertes.');return;}
if(isMatchRegistrationClosed(match)){

  alert(
    'Les inscriptions sont terminées pour ce match.'
  );

  await loadData();

  return;
}
    
    const previous=appData?.att?.find(a=>a.match_id===matchId);
    if(previous?.ticket_status==='assigned'||cancellationFor(match))return;

    const ticketRequestedAt=
  answer==='yes'
    ? (previous?.answer==='yes' && previous?.ticket_requested_at
        ? previous.ticket_requested_at
        : new Date().toISOString())
    : null;

    const r=await sb
      .from('match_attendance')
      .upsert(
        {
          match_id:matchId,
          supporter_id:profile.id,
          answer,
          ticket_requested_at:ticketRequestedAt,
          updated_at:new Date().toISOString()
        },
        {
          onConflict:'match_id,supporter_id'
        }
      );


    if(r.error){

      alert(
        'Impossible d’enregistrer la réponse : '
        +r.error.message
      );

      return;
    }

window.editingMatchChoice = null;
    haptic();feedback("Réponse enregistrée.");
    await loadData();
  };



  /* =========================
     SESSION
     ========================= */

  sb.auth.onAuthStateChange(
    (event,session)=>{

      if(
        event==='SIGNED_IN'
        &&
        session
      ){
        setTimeout(loadProfile,0);
      }

    }
  );


// ==========================================
// LES COMPTES DES VERTS
// CHAT TEMPORAIRE PAR MATCH
// ==========================================

let chatRooms = [];
let chatRoomId = null;
let chatChannel = null;
let chatMessages = [];
let chatParticipants = [];
let chatPreference = null;
let chatUnread = new Map();

let chatTypingTimer = null;
let chatLastTyping = 0;
let chatAccessBusy = false;
let chatMessagesBusy = false;
let chatSending = false;
let chatGeneration = 0;
let chatDraft = "";
let chatMessageLimit = 100;
let chatExtras=null, chatReply=null, chatEdit=null;
let chatExtraBusy=false;
const chatEmojis=['👍','👎','💚','😂','🔥','👏','⚽'];
const reactionLabels=['Pouce levé','Pouce baissé','Cœur vert','Rire','Flamme','Applaudissements','Ballon'];
const composerEmojis=['👍','👎','💚','🔥','😂','😊','👏','⚽','🙌','❤️'];
const emojiLabels=['Pouce levé','Pouce baissé','Cœur vert','Flamme','Rire','Sourire','Applaudissements','Ballon','Bravo','Cœur rouge'];
const chatIcon=(d)=>`<svg class="ico" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const muteIcon=muted=>muted?chatIcon('<path d="m3 3 18 18M9 4a6 6 0 0 1 9 5v2m-2 6H3c0-2 3-2 3-8l1-3m3 14a2 2 0 0 0 4 0"/>'):I('bell');
function chatStatus(text){const e=document.getElementById('chatStatus');if(e)e.textContent=text;}
async function extraAction(action,id=null,text=null,options=null,choice=null){
  if(!chatRoomId||!chatExtras||chatExtraBusy)throw Error('Action indisponible');
  const match=chatRoomId,gen=chatGeneration;chatExtraBusy=true;
  try{const r=await sb.rpc('verts_chat_action_v515',{p_match_id:match,p_action:action,p_message_id:id,p_text:text,p_options:options,p_choice:choice});
  if(r.error)throw r.error;if(gen!==chatGeneration)return false;return true;}
  finally{chatExtraBusy=false;}
}
async function runChatAction(...args){try{if(await extraAction(...args)){haptic();await refreshChatMessages();}}catch(e){chatStatus('Action impossible : réessaie.');console.warn(e);}}
function chatMode(){const el=document.getElementById('chatReplyBanner');if(!el)return;const m=chatReply||chatEdit;el.hidden=!m;el.textContent=m?(chatEdit?'Modification : ':'Réponse à : ')+m.message.slice(0,100)+' · Annuler':'';}
function showMessageMenu(id){
 const m=chatMessages.find(x=>String(x.id)===String(id));if(!m)return;
 const mine=m.supporter_id===profile.id;const d=chatExtras?.messages?.[m.id]||{};
 const dialog=document.getElementById('chatActions');if(!dialog)return;
 // Un clic/toucher sur le fond du menu ferme uniquement les actions du message.
 // Le début ET la fin du geste doivent être hors du rectangle du dialogue.
 let backdropStart=null;
 const outside=e=>{const r=dialog.getBoundingClientRect();return e.target===dialog&&(e.clientX<r.left||e.clientX>=r.right||e.clientY<r.top||e.clientY>=r.bottom);};
 dialog.onpointerdown=e=>{backdropStart=e.isPrimary&&e.button===0&&outside(e)?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;};
 dialog.onpointermove=e=>{if(backdropStart&&e.pointerId===backdropStart.id&&Math.hypot(e.clientX-backdropStart.x,e.clientY-backdropStart.y)>10)backdropStart=null;};
 dialog.onpointercancel=()=>{backdropStart=null;};
 dialog.onclick=e=>{const start=backdropStart;backdropStart=null;if(dialog.open&&start&&outside(e)&&Math.hypot(e.clientX-start.x,e.clientY-start.y)<=10){e.preventDefault();e.stopPropagation();dialog.close();}};
 dialog.innerHTML=`<h3>Actions du message</h3>${chatExtras?`<div class="reaction-picker">${chatEmojis.map((e,i)=>{const mine=(d.reactions||[]).some(r=>r.emoji===e&&r.mine);return `<button data-react="${e}" type="button" aria-label="${reactionLabels[i]}" aria-pressed="${mine}" class="${mine?'selected':''}">${e}</button>`;}).join('')}</div><button data-action="reply">Répondre</button>${mine&&!d.options?'<button data-action="edit">Modifier mon message</button>':''}${mine?`<button data-action="${String(chatExtras.pin?.id)===String(id)?'unpin':'pin'}">${String(chatExtras.pin?.id)===String(id)?'Retirer l’épingle':'Épingler'}</button>`:''}`:''}<button data-action="copy">Copier</button>${mine?'<button data-action="delete" class="danger">Supprimer mon message</button>':''}<button data-action="close">Fermer</button>`;
 dialog.querySelectorAll('[data-react]').forEach(b=>b.onclick=()=>{dialog.close();runChatAction('react',m.id,b.dataset.react);});
 dialog.querySelectorAll('[data-action]').forEach(b=>b.onclick=async()=>{dialog.close();const a=b.dataset.action;if(a==='close')return;if(a==='delete'){deleteChatMessage(m.id);return;}if(a==='copy'){try{await navigator.clipboard.writeText(m.message);chatStatus('Message copié.');}catch{chatStatus('Copie indisponible.');}return;}if(a==='reply'||a==='edit'){chatReply=a==='reply'?m:null;chatEdit=a==='edit'?m:null;const input=document.getElementById('chatInput');if(chatEdit){chatDraft=m.message;input.value=chatDraft;}chatMode();input.focus();return;}runChatAction(a,m.id);});
 if(!dialog.open)dialog.showModal();
}
function chatCreate(kind){
 const d=document.getElementById('chatActions');if(!d||!chatExtras)return;
 // Le même dialogue sert aux formulaires : ne pas perdre une saisie au toucher extérieur.
 d.onpointerdown=d.onpointermove=d.onpointercancel=d.onclick=null;
 const poll=kind==='poll';
 const hero=poll
   ? `${chatIcon('<path d="M4 19h16"/><path d="M7 16V9"/><path d="M12 16V5"/><path d="M17 16v-3"/>')}`
   : `${chatIcon('<path d="M21 10c0 7-9 12-9 12s-9-5-9-12a9 9 0 1 1 18 0Z"/><circle cx="12" cy="10" r="3"/>')}`;
 const pollOptions=[0,1,2,3,4].map((i)=>`<label class="chat-field chat-option-field ${i<2?'is-required':''}"><span>Option ${i+1}${i<2?' *':''}</span><input name="opt" maxlength="100" ${i<2?'required':''} placeholder="${['Oui','Non','Peut-être','Autre porte','Autre idée'][i]||('Option '+(i+1))}"></label>`).join('');
 d.innerHTML=`<form id="chatExtraForm" class="chat-extra-form ${poll?'is-poll':'is-meeting'}">
   <div class="chat-extra-header">
     <div class="chat-extra-hero">${hero}</div>
     <div class="chat-extra-heading">
       <h3>${poll?'Créer un sondage':'Partager un rendez-vous'}</h3>
       <p>${poll?'Pose une question rapide au groupe. Deux options minimum, cinq maximum.':'Partage un lieu simple pour se retrouver avant le match.'}</p>
     </div>
   </div>
   <label class="chat-field chat-main-field">
     <span>${poll?'Question':'Adresse ou lieu du rendez-vous'}</span>
     <textarea name="text" required maxlength="${poll?200:300}" rows="2" placeholder="${poll?'Ex. On se retrouve à quelle porte ?':'Saisis le lieu du rendez-vous'}"></textarea>
     <small>${poll?'Sois clair et court pour faciliter les réponses.':'Tu peux mettre une adresse, une porte, un repère ou un lieu précis.'}</small>
   </label>
   ${poll?`<div class="chat-option-grid">${pollOptions}</div><div class="chat-option-help">Les options 1 et 2 sont obligatoires. Les suivantes sont facultatives.</div>`:''}
   <div class="chat-extra-actions"><button type="submit" class="chat-extra-submit">Publier</button><button type="button" id="chatDialogCancel" class="chat-extra-cancel">Annuler</button></div>
 </form>`;
 d.querySelector('#chatDialogCancel').onclick=()=>d.close();
 d.querySelector('form').onsubmit=async e=>{
   e.preventDefault();
   const f=new FormData(e.target);
   const opts=poll?f.getAll('opt').map(x=>x.trim()).filter(Boolean):null;
   const text=String(f.get('text')||'').trim();
   if(!text||poll&&(opts.length<2||new Set(opts.map(x=>x.toLowerCase())).size!==opts.length))return;
   const b=e.target.querySelector('[type=submit]');
   b.disabled=true;
   try{if(await extraAction(kind,null,text,opts)){d.close();await refreshChatMessages();}}
   catch{chatStatus('Publication impossible.');d.close();}
   finally{b.disabled=false;}
 };
 if(!d.open)d.showModal();
}


let chatRequestedMatch =
  new URLSearchParams(location.search).get("page") === "chat"
    ? new URLSearchParams(location.search).get("match")
    : null;


// ==========================================
// Vérification des conversations accessibles
// ==========================================

async function refreshChatAccess(){

  if(!profile || profile.must_change_password ||
     chatAccessBusy ||
     document.visibilityState === "hidden"){
    return;
  }

  chatAccessBusy = true;

  const supporterId = profile.id;

  try {

    const {data,error} = await sb.rpc(
      "get_my_match_chats"
    );

    if(!profile || profile.id !== supporterId){
      return;
    }

    if(error){
      chatRooms = [];
      throw error;
    }

    chatRooms = (data || []).filter(room =>
      new Date(room.expires_at).getTime() > Date.now() && !appData?.cancellations?.some(c=>c.match_id===room.match_id)
    );

    // Fermer une conversation devenue inaccessible.

    if(chatRoomId && !chatRooms.some(
      room => room.match_id === chatRoomId
    )){
      leaveChatRoom();
    }

    if(currentPage === "chat" && !chatRooms.length){
      currentPage = "home";
      renderPage();
    }

    updateChatNavigation();

    // Ouverture depuis une notification push.

    if(chatRequestedMatch){

      const requested = chatRequestedMatch;

      chatRequestedMatch = null;

      const url = new URL(location.href);

      url.searchParams.delete("page");
      url.searchParams.delete("match");

      history.replaceState(null,"",url);

      if(chatRooms.some(
        room => room.match_id === requested
      )){
        window.changePage("chat");
        await openChatRoom(requested);
      }
    }

    const unreadOk=await refreshChatUnread();
    await refreshHomeChatPreview();

    if(currentPage === "home" && document.getElementById("pageContent"))renderPage();
    if(currentPage === "chat" && !chatRoomId){
      renderChatPage();
    }
    return unreadOk!==false;

  }catch(error){

    console.error("Erreur accès chat :",error.message);

    chatRooms = [];
    leaveChatRoom();

    if(currentPage === "chat"){
      currentPage = "home";
      renderPage();
    }

    updateChatNavigation();
    return false;

  }finally{

    chatAccessBusy = false;

  }
}


// ==========================================
// Affichage conditionnel dans la navigation
// ==========================================

function chatUnreadTotal(){
  return chatRooms.reduce((sum,room)=>sum+(chatUnread.get(room.match_id)||0),0);
}

function updateChatNavigation(){

  const button = document.getElementById(
    "chatNavButton"
  );

  const badge = document.getElementById(
    "chatUnreadBadge"
  );

  if(button){
    button.hidden = chatRooms.length === 0;
    const desktop=document.getElementById("chatDesktopButton");if(desktop)desktop.hidden=button.hidden;
  }

  const total = chatUnreadTotal();
  const homeShortcut = document.getElementById('homeChatShortcut');
  if(!chatRooms.length) homeChatPreview=null;
  if(homeShortcut){
    homeShortcut.hidden = chatRooms.length === 0;
    homeShortcut.innerHTML=renderHomeChatCard();
  }
  const page=document.getElementById('pageContent');
  if(page?.dataset.page==='home')page.classList.toggle('has-home-chat',chatRooms.length>0);

  if(badge){
    badge.hidden = total === 0;
    badge.textContent = total > 99 ? "99+" : total;
  }

  const nav = document.querySelector(".bottom-nav");

  if(nav){
    nav.classList.toggle(
      "chat-nav-available",
      chatRooms.length > 0
    );
    nav.style.setProperty("--nav-count",chatRooms.length?5:4);
  }
}


// ==========================================
// Compteur des messages non lus
// ==========================================

async function refreshChatUnread(){

  if(!profile) return;

  const supporterId = profile.id;
  let complete=true;

  for(const room of [...chatRooms]){

    const pref = await sb
      .from("match_chat_preferences")
      .select("last_read_message_id")
      .eq("match_id",room.match_id)
      .eq("supporter_id",supporterId)
      .maybeSingle();

    if(pref.error){complete=false;continue;}

    const lastRead =
      pref.data?.last_read_message_id || 0;

    const unread = await sb
      .from("match_chat_messages")
      .select("id",{
        count:"exact",
        head:true
      })
      .eq("match_id",room.match_id)
      .neq("supporter_id",supporterId)
      .gt("id",lastRead);

    if(!profile || profile.id !== supporterId){
      return;
    }

    if(!unread.error){
      chatUnread.set(
        room.match_id,
        unread.count || 0
      );
    }else complete=false;
  }

  updateChatNavigation();
  return complete;
}


// ==========================================
// Liste des conversations
// ==========================================

function renderChatPage(){

  const content = document.getElementById(
    "pageContent"
  );

  if(!content) return;

  if(chatRoomId){

    const room = chatRooms.find(
      item => item.match_id === chatRoomId
    );

    if(room){

      renderChatConversation(room);

      refreshChatMessages();

      return;
    }

    leaveChatRoom();
  }

  content.innerHTML = `

    <section class="verts-chat-page">

      <div class="chat-kicker">
        ESPACE SUPPORTER
      </div>

      <h1>Discussions</h1>

      <p class="chat-subtitle">
        Discute avec les supporters présents au match.
      </p>

      ${
        chatRooms.length
        ? chatRooms.map(room => `

          <button
            type="button"
            class="chat-room-card"
            data-chat-room="${esc(room.match_id)}"
          >

            <span class="chat-room-avatar">${I('chat')}</span>

            <span class="chat-room-info">

              <strong>${esc(room.match_name)}</strong>

              <small>
                ${Number(room.participant_count) || 0}
                participant(s)
              </small>

              <small>
                Jusqu'au
                ${esc(formatChatExpiry(room.expires_at))}
              </small>

            </span>

            ${
              chatUnread.get(room.match_id)
              ? `<span class="chat-room-count">
                  ${chatUnread.get(room.match_id)}
                </span>`
              : ""
            }

            <span>›</span>

          </button>

        `).join("")
        : `<div class="chat-empty">
            Aucune conversation disponible.
          </div>`
      }

    </section>
  `;

  content.querySelectorAll(
    "[data-chat-room]"
  ).forEach(button => {

    button.onclick = () =>
      openChatRoom(button.dataset.chatRoom);

  });
}


// ==========================================
// Formatage des dates
// ==========================================

function formatChatExpiry(value){

  return new Intl.DateTimeFormat("fr-FR",{
    timeZone:"Europe/Paris",
    day:"numeric",
    month:"long",
    hour:"2-digit",
    minute:"2-digit"
  }).format(new Date(value));
}


function formatChatTime(value){

  return new Intl.DateTimeFormat("fr-FR",{
    timeZone:"Europe/Paris",
    hour:"2-digit",
    minute:"2-digit"
  }).format(new Date(value));
}


// ==========================================
// Ouverture d'une conversation
// ==========================================

async function openChatRoom(matchId){

  if(!profile) return;

  if(!chatRooms.some(
    room => room.match_id === matchId
  )){
    return;
  }

  leaveChatRoom();

  chatRoomId = matchId;

  chatGeneration++;

  chatMessageLimit = 100;

  const generation = chatGeneration;

  try {

    const access = await sb.rpc(
      "can_access_match_chat",
      {p_match_id:matchId}
    );

    if(generation !== chatGeneration) return;

    if(access.error || access.data !== true){
      throw new Error("Conversation inaccessible");
    }

    const participants = await sb.rpc(
      "get_match_chat_participants",
      {p_match_id:matchId}
    );

    if(participants.error){
      throw participants.error;
    }

    const preferences = await sb
      .from("match_chat_preferences")
      .select("muted,last_read_message_id")
      .eq("match_id",matchId)
      .eq("supporter_id",profile.id)
      .maybeSingle();

    if(preferences.error){
      throw preferences.error;
    }

    if(generation !== chatGeneration) return;

    chatParticipants = participants.data || [];

    chatPreference = preferences.data || {
      muted:false,
      last_read_message_id:0
    };

    currentPage = "chat";

    renderChatPage();

    // Actualisation instantanée à chaque changement.

    chatChannel = sb.channel(
      "verts-match-chat-" + matchId
    )

    .on("postgres_changes",{
      event:"INSERT",
      schema:"public",
      table:"match_chat_events",
      filter:"match_id=eq." + matchId
    },()=>{
      refreshChatMessages();
    })

    .on("postgres_changes",{
      event:"UPDATE",
      schema:"public",
      table:"match_chat_events",
      filter:"match_id=eq." + matchId
    },()=>{
      refreshChatMessages();
    })

    .subscribe(status => {

      if(status === "SUBSCRIBED"){
        refreshChatMessages();
      }

    });

  }catch(error){

    if(generation !== chatGeneration) return;

    console.error("Erreur ouverture chat :",error.message);

    leaveChatRoom();

    renderChatPage();

    alert("Impossible d'ouvrir cette conversation.");

  }
}


// ==========================================
// Fermeture d'une conversation
// ==========================================

function leaveChatRoom(){

  const previousRoom = chatRoomId;

  chatGeneration++;

  clearTimeout(chatTypingTimer);

  if(previousRoom && profile){

    sb.rpc("set_match_chat_typing",{
      p_match_id:previousRoom,
      p_typing:false
    }).then(()=>{});

  }

  if(chatChannel){

    sb.removeChannel(chatChannel);

    chatChannel = null;
  }

  chatRoomId = null;
  chatExtras=null;chatReply=null;chatEdit=null;
  chatMessages = [];
  chatParticipants = [];
  chatPreference = null;
  chatDraft = "";
  chatLastTyping = 0;
  chatMessageLimit = 100;
}


// ==========================================
// Interface de la conversation
// ==========================================

function renderChatConversation(room){

  const content = document.getElementById(
    "pageContent"
  );

  if(!content) return;

  content.innerHTML = `

    <section class="verts-chat-page chat-conversation">

      <div class="chat-header">

        <button id="chatBack"
                class="chat-icon-button"
                aria-label="Retour">
          ${chatIcon('<path d="m15 6-6 6 6 6"/>')}
        </button>

        <div class="chat-header-title">

          <strong>${esc(room.match_name)}</strong>

          <button id="chatShowParticipants"
                  class="chat-participant-button">

            ${chatParticipants.length}
            participant(s) · Voir

          </button>

        </div>

        <button id="chatMute"
                class="chat-icon-button"
                aria-label="Notifications du chat" aria-pressed="${!!chatPreference?.muted}">

          ${muteIcon(chatPreference?.muted)}

        </button>

      </div>

      <div class="chat-expiry">

        Conversation disponible jusqu'au
        ${esc(formatChatExpiry(room.expires_at))}.

      </div>

      <div id="chatParticipantsPanel"
           class="chat-participants-panel"
           hidden>

        <strong>Participants</strong>

        ${chatParticipants.map(person => `
          <div class="chat-person">

            <span class="chat-person-avatar">
              ${esc(person.supporter_name.charAt(0))}
            </span>

            ${esc(person.supporter_name)}

          </div>
        `).join("")}

      </div>

      <div id="chatPinned" class="chat-pinned" hidden></div>
      <div id="chatTools" class="chat-tools" hidden><button type="button" id="chatPoll">＋ Sondage</button><button type="button" id="chatMeeting">＋ Rendez-vous</button></div>
      <dialog id="chatActions" class="chat-actions-dialog"></dialog>
      <div id="chatMessageList"
           class="chat-message-list">
      </div>

      <div id="chatTypingIndicator"
           class="chat-typing-indicator"
           aria-live="polite">
      </div>

      <button id="chatReplyBanner" class="chat-reply-banner" type="button" hidden></button>
      <div id="chatEmojiPanel" class="chat-emoji-panel" hidden aria-label="Émojis rapides">${composerEmojis.map((e,i)=>`<button type="button" data-insert-emoji="${e}" aria-label="${emojiLabels[i]}" title="${emojiLabels[i]}">${e}</button>`).join('')}</div>
      <form id="chatComposer"
            class="chat-composer">

        <button id="chatEmojiToggle" type="button" aria-label="Ajouter un émoji" aria-expanded="false" aria-controls="chatEmojiPanel">${chatIcon('<circle cx="12" cy="12" r="9"/><path d="M8 14a4 4 0 0 0 8 0M9 9h.01M15 9h.01"/>')}</button>
        <textarea
          id="chatInput"
          maxlength="2000"
          rows="1"
          placeholder="Écrire un message..."
          aria-label="Message"
        >${esc(chatDraft)}</textarea>

        <button id="chatSend"
                type="submit"
                aria-label="Envoyer">

          ${chatIcon('<path d="m22 2-7 20-4-9-9-4 20-7ZM22 2 11 13"/>')}

        </button>

      </form>

      <div id="chatStatus"
           class="chat-status"
           aria-live="polite"></div>

    </section>

  `;

  document.getElementById("chatBack").onclick =
    () => {
      leaveChatRoom();
      renderChatPage();
    };

  document.getElementById(
    "chatShowParticipants"
  ).onclick = () => {

    const panel = document.getElementById(
      "chatParticipantsPanel"
    );

    panel.hidden = !panel.hidden;

  };

  document.getElementById("chatMute").onclick =
    toggleChatMute;

  document.getElementById("chatComposer").onsubmit =
    event => {

      event.preventDefault();

      setEmojiOpen(false);
      sendChatMessage();

    };

  const emojiToggle=document.getElementById('chatEmojiToggle'),emojiPanel=document.getElementById('chatEmojiPanel');
  const setEmojiOpen=open=>{emojiPanel.hidden=!open;emojiToggle.setAttribute('aria-expanded',String(open));};
  emojiToggle.onclick=()=>setEmojiOpen(emojiPanel.hidden);
  emojiPanel.querySelectorAll('[data-insert-emoji]').forEach(b=>b.onclick=()=>{
    const input=document.getElementById('chatInput'),e=b.dataset.insertEmoji;
    if(input.value.length-(input.selectionEnd-input.selectionStart)+e.length>input.maxLength)return;
    input.setRangeText(e,input.selectionStart,input.selectionEnd,'end');
    input.dispatchEvent(new Event('input',{bubbles:true}));setEmojiOpen(false);input.focus();
  });
  document.getElementById("chatInput").oninput =
    event => {

      chatDraft = event.target.value;

      signalChatTyping();

    };

  document.getElementById('chatPoll').onclick=()=>chatCreate('poll');
  document.getElementById('chatMeeting').onclick=()=>chatCreate('meeting');
  document.getElementById('chatReplyBanner').onclick=()=>{chatReply=null;chatEdit=null;chatMode();};
  chatMode();
  drawChatMessages();
}


// ==========================================
// Récupération des messages
// ==========================================

async function refreshChatMessages(){

  if(!profile || !chatRoomId ||
     currentPage !== "chat" ||
     chatMessagesBusy ||
     document.visibilityState === "hidden"){
    return;
  }

  const matchId = chatRoomId;
  const generation = chatGeneration;

  chatMessagesBusy = true;

  try {

    const access = await sb.rpc(
      "can_access_match_chat",
      {p_match_id:matchId}
    );

    if(generation !== chatGeneration) return;

    if(access.error || access.data !== true){

      leaveChatRoom();

      await refreshChatAccess();

      if(currentPage === "chat"){
        renderChatPage();
      }

      return;
    }

    const {data,error} = await sb
      .from("match_chat_messages")
      .select("id,supporter_id,message,created_at")
      .eq("match_id",matchId)
      .order("id",{ascending:false})
      .limit(chatMessageLimit);

    if(error) throw error;

    if(generation !== chatGeneration) return;

    chatMessages = (data || []).reverse();
    // Le chat classique reste disponible si la migration optionnelle n'est pas installée.
    try{const extra=await sb.rpc('verts_chat_details_v515',{p_match_id:matchId,p_ids:chatMessages.map(m=>m.id)});
      if(generation!==chatGeneration)return;
      chatExtras=extra.error?null:extra.data;
    }catch{if(generation!==chatGeneration)return;chatExtras=null;}
    drawChatMessages();

    if(chatMessages.length &&
       document.visibilityState === "visible"){

      const lastMessage =
        chatMessages[chatMessages.length - 1];

      await markChatRead(lastMessage.id);

    }

  }catch(error){

    console.error(
      "Erreur lecture messages :",
      error.message
    );

    if(generation === chatGeneration){

      const list = document.getElementById(
        "chatMessageList"
      );

      if(list){
        list.textContent =
          "Impossible d'actualiser les messages.";
      }
    }

  }finally{

    chatMessagesBusy = false;

  }
}


// ==========================================
// Affichage sécurisé des messages
// ==========================================

function drawChatMessages(){

  const list = document.getElementById(
    "chatMessageList"
  );

  if(!list || !profile) return;

  const nearBottom =
    list.scrollHeight -
    list.scrollTop -
    list.clientHeight < 120;

  const previousScroll = list.scrollTop;
  const pinned=document.getElementById('chatPinned'),tools=document.getElementById('chatTools');
  if(tools)tools.hidden=!chatExtras;
  if(pinned){pinned.hidden=!chatExtras?.pin;pinned.textContent=chatExtras?.pin?'ÉPINGLÉ · '+chatExtras.pin.message:'';}
  if(!chatExtras&&(chatReply||chatEdit)){chatReply=null;chatEdit=null;chatMode();}

  const names = new Map(

    chatParticipants.map(person => [

      person.supporter_id,

      person.supporter_name

    ])

  );

  list.innerHTML =

    (
      chatMessages.length >= chatMessageLimit
      && chatMessageLimit < 1000

      ? `<button id="chatLoadOlder"
                 class="chat-load-older">
          Voir les messages précédents
         </button>`

      : ""
    )

    +

    (
      chatMessages.length

      ? chatMessages.map((message,index) => {

          const mine =
            message.supporter_id === profile.id;

          const name =
            names.get(message.supporter_id)
            || "Supporter";

          const day=parisDate(new Date(message.created_at),{day:'numeric',month:'long',year:'numeric'});
          const prev=chatMessages[index-1];
          const dayBreak=!prev||day!==parisDate(new Date(prev.created_at),{day:'numeric',month:'long',year:'numeric'});
          const dayLabel=day===parisDate(new Date(),{day:'numeric',month:'long',year:'numeric'})?'Aujourd’hui':day;
          const d=chatExtras?.messages?.[message.id]||{};
          const quote=d.reply?`<div class="chat-quote"><b>${esc(names.get(d.reply.supporter_id)||'Supporter')}</b><br>${esc(d.reply.message)}</div>`:'';
          const reactions=(d.reactions||[]).map(r=>`<button type="button" data-reaction-id="${esc(message.id)}" data-emoji="${esc(r.emoji)}" class="chat-reaction ${r.mine?'selected':''}">${esc(r.emoji)} ${esc(r.count)}</button>`).join('');
          const votes=Array.isArray(d.options)?`<div class="chat-poll">${d.options.map((o,i)=>`<button type="button" class="${d.my_vote===i?'selected':''}" data-vote-id="${esc(message.id)}" data-choice="${i}">${esc(o)} <span>${esc(d.votes?.[i]||0)} vote(s)</span></button>`).join('')}</div>`:'';
          const meeting=d.meeting?`<a class="chat-meeting" href="https://www.google.com/maps/search/?api=1&amp;query=${esc(encodeURIComponent(message.message))}" target="_blank" rel="noopener noreferrer">Voir le rendez-vous sur la carte ↗</a>`:'';
          return `

            ${dayBreak?`<div class="chat-date-divider"><span>${esc(dayLabel)}</span></div>`:''}
            <div class="chat-message-row
                        ${mine ? "chat-mine" : ""}">

              <div class="chat-bubble">

                ${
                  !mine
                  ? `<div class="chat-author">
                       ${esc(name)}
                     </div>`
                  : ""
                }

                ${quote}<div class="chat-message-text">${esc(message.message)}</div>${votes}${meeting}${reactions?`<div class="chat-reactions">${reactions}</div>`:''}

                <div class="chat-message-meta">

                  <span>
                    ${esc(formatChatTime(
                      message.created_at
                    ))}
                  </span>

                  ${d.edited_at?'<span>modifié</span>':''}
                  <button type="button" class="chat-menu-button" title="Réagir ou répondre" data-chat-menu="${esc(message.id)}" aria-label="Réagir ou répondre au message">⋯</button>

                </div>

              </div>

            </div>

          `;

        }).join("")

      : `<div class="chat-empty">
          Aucun message pour le moment.<br>
          Lance la conversation ! 💚
         </div>`
    );

  list.querySelectorAll('[data-chat-menu]').forEach(b=>b.onclick=()=>showMessageMenu(b.dataset.chatMenu));
  list.querySelectorAll('[data-reaction-id]').forEach(b=>b.onclick=()=>runChatAction('react',b.dataset.reactionId,b.dataset.emoji));
  list.querySelectorAll('[data-vote-id]').forEach(b=>b.onclick=()=>runChatAction('vote',b.dataset.voteId,null,null,Number(b.dataset.choice)));
  // Toucher ou cliquer une bulle ouvre les actions du message exact.
  // Les votes, liens Maps, réactions existantes et gestes de défilement restent indépendants.
  list.querySelectorAll('.chat-bubble').forEach(b=>{
    let timer=null,start=null,moved=false,held=false;
    const interactive=e=>!!e.target.closest('button,a,input,textarea,select,label,[contenteditable]');
    const clear=()=>{clearTimeout(timer);timer=null;};
    const open=()=>{
      const id=b.querySelector('[data-chat-menu]')?.dataset.chatMenu;
      if(id&&!document.getElementById('chatActions')?.open)showMessageMenu(id);
    };
    b.addEventListener('pointerdown',e=>{
      clear();start=null;moved=false;held=false;
      if(interactive(e)||!e.isPrimary||e.button!==0)return;
      start={x:e.clientX,y:e.clientY,id:e.pointerId};
      if(e.pointerType==='touch'||e.pointerType==='pen')timer=setTimeout(()=>{if(start&&!moved){held=true;open();}},550);
    });
    b.addEventListener('pointermove',e=>{
      if(start&&start.id===e.pointerId&&Math.hypot(e.clientX-start.x,e.clientY-start.y)>10){moved=true;clear();}
    });
    b.addEventListener('pointerup',()=>{clear();start=null;});
    for(const ev of ['pointercancel','pointerleave'])b.addEventListener(ev,()=>{clear();if(start)moved=true;start=null;});
    b.addEventListener('click',e=>{
      if(interactive(e)||moved||held||String(window.getSelection?.()||'').trim())return;
      open();
    });
    b.addEventListener('contextmenu',e=>{
      if(interactive(e))return;e.preventDefault();clear();held=true;open();
    });
  });
  list.querySelectorAll(
    "[data-delete-message]"
  ).forEach(button => {

    button.onclick = () =>
      deleteChatMessage(
        button.dataset.deleteMessage
      );

  });

  const older = document.getElementById(
    "chatLoadOlder"
  );

  if(older){

    older.onclick = () => {

      chatMessageLimit = Math.min(
        chatMessageLimit + 100,
        1000
      );

      refreshChatMessages();

    };
  }

  if(nearBottom){
    list.scrollTop = list.scrollHeight;
  }else{
    list.scrollTop = previousScroll;
  }
}


// ==========================================
// Envoi d'un message
// ==========================================

async function sendChatMessage(){

  if(chatSending || !profile || !chatRoomId){
    return;
  }

  const input = document.getElementById(
    "chatInput"
  );

  const button = document.getElementById(
    "chatSend"
  );

  const text = input?.value.trim() || "";

  if(!text || text.length > 2000) return;

  const matchId = chatRoomId;
  const generation = chatGeneration;

  chatSending = true;

  if(button) button.disabled = true;

  try {

    const mode=chatEdit?'edit':chatReply?'reply':null;
    if(mode){if(!await extraAction(mode,(chatEdit||chatReply).id,text))return;chatReply=null;chatEdit=null;chatMode();}
    else {
    const {error} = await sb
      .from("match_chat_messages")
      .insert({

        match_id:matchId,

        supporter_id:profile.id,

        message:text

      });

    if(error) throw error;
    }

    if(generation !== chatGeneration) return;
    haptic();

    // Ne pas effacer un nouveau texte déjà saisi.

    if(chatDraft.trim() === text){

      chatDraft = "";

      if(input) input.value = "";
    }

    clearTimeout(chatTypingTimer);

    await sb.rpc("set_match_chat_typing",{

      p_match_id:matchId,

      p_typing:false

    });

    await refreshChatMessages();

  }catch(error){

    console.error(
      "Erreur envoi chat :",
      error.message
    );

    if(generation === chatGeneration){
      alert("Impossible d'envoyer le message.");
    }

  }finally{

    chatSending = false;

    if(button) button.disabled = false;
  }
}


// ==========================================
// Suppression de ses propres messages
// ==========================================

async function deleteChatMessage(messageId){

  if(!profile || !chatRoomId) return;

  if(!confirm("Supprimer définitivement ce message ?")){
    return;
  }

  const {error} = await sb
    .from("match_chat_messages")
    .delete()
    .eq("id",messageId)
    .eq("match_id",chatRoomId)
    .eq("supporter_id",profile.id);

  if(error){

    alert("Impossible de supprimer ce message.");

    return;
  }

  await refreshChatMessages();
}


// ==========================================
// Enregistrement des préférences
// ==========================================

async function saveChatPreference(changes){

  if(!profile || !chatRoomId) return;

  const matchId = chatRoomId;
  const supporterId = profile.id;
  const generation = chatGeneration;

  const existing = await sb
    .from("match_chat_preferences")
    .select("muted,last_read_message_id")
    .eq("match_id",matchId)
    .eq("supporter_id",supporterId)
    .maybeSingle();

  if(existing.error) throw existing.error;

  if(generation !== chatGeneration) return;

  let result;

  if(!existing.data){

    result = await sb
      .from("match_chat_preferences")
      .insert({

        match_id:matchId,

        supporter_id:supporterId,

        ...changes

      });

    if(result.error?.code === "23505"){

      result = await sb
        .from("match_chat_preferences")
        .update(changes)
        .eq("match_id",matchId)
        .eq("supporter_id",supporterId);

    }

  }else{

    if(changes.last_read_message_id !== undefined){

      changes.last_read_message_id = Math.max(

        Number(existing.data.last_read_message_id),

        Number(changes.last_read_message_id)

      );
    }

    result = await sb
      .from("match_chat_preferences")
      .update(changes)
      .eq("match_id",matchId)
      .eq("supporter_id",supporterId);

  }

  if(result.error) throw result.error;

  if(generation !== chatGeneration) return;

  chatPreference = {

    muted:false,

    last_read_message_id:0,

    ...existing.data,

    ...chatPreference,

    ...changes

  };
}


// ==========================================
// Messages lus
// ==========================================

async function markChatRead(messageId){

  if(Number(messageId) <= Number(
    chatPreference?.last_read_message_id || 0
  )){
    return;
  }

  const matchId = chatRoomId;

  try {

    await saveChatPreference({
      last_read_message_id:messageId
    });

    if(chatRoomId === matchId){

      chatUnread.set(matchId,0);

      updateChatNavigation();

    }

  }catch(error){

    console.error(
      "Erreur messages lus :",
      error.message
    );

  }
}


// ==========================================
// Mode silencieux individuel
// ==========================================

async function toggleChatMute(){

  const button = document.getElementById(
    "chatMute"
  );

  if(button) button.disabled = true;

  try {

    const muted = !chatPreference?.muted;

    await saveChatPreference({muted});

    if(button){

      button.innerHTML = muteIcon(muted);
      button.setAttribute("aria-pressed",String(muted));

      button.title = muted
        ? "Réactiver les notifications"
        : "Mettre en silencieux";

    }

    const status = document.getElementById(
      "chatStatus"
    );

    if(status){

      status.textContent = muted

        ? "Notifications du chat désactivées."

        : "Notifications du chat activées.";

    }

  }catch(error){

    alert("Impossible de modifier les notifications.");

  }finally{

    if(button) button.disabled = false;

  }
}


// ==========================================
// Indicateur de saisie
// ==========================================

function signalChatTyping(){

  if(!chatRoomId || !profile) return;

  const matchId = chatRoomId;

  clearTimeout(chatTypingTimer);

  if(!chatDraft.trim()){

    sb.rpc("set_match_chat_typing",{

      p_match_id:matchId,

      p_typing:false

    }).then(()=>{});

    chatLastTyping = 0;

    return;
  }

  const now = Date.now();

  if(now - chatLastTyping >= 2500){

    chatLastTyping = now;

    sb.rpc("set_match_chat_typing",{

      p_match_id:matchId,

      p_typing:true

    }).then(()=>{});

  }

  chatTypingTimer = setTimeout(()=>{

    if(chatRoomId === matchId && profile){

      sb.rpc("set_match_chat_typing",{

        p_match_id:matchId,

        p_typing:false

      }).then(()=>{});

      chatLastTyping = 0;

    }

  },3000);
}


async function refreshChatTyping(){

  if(!profile || !chatRoomId ||
     currentPage !== "chat" ||
     document.visibilityState === "hidden"){
    return;
  }

  const matchId = chatRoomId;
  const generation = chatGeneration;

  const {data,error} = await sb
    .from("match_chat_typing")
    .select("supporter_id,typing_until")
    .eq("match_id",matchId)
    .neq("supporter_id",profile.id);

  if(generation !== chatGeneration) return;

  const indicator = document.getElementById(
    "chatTypingIndicator"
  );

  if(!indicator) return;

  if(error){

    indicator.textContent = "";

    return;
  }

  const names = (data || [])

    .filter(person =>
      new Date(person.typing_until).getTime() > Date.now()
    )

    .map(person =>

      chatParticipants.find(

        participant =>

          participant.supporter_id ===
          person.supporter_id

      )?.supporter_name

    )

    .filter(Boolean);

  indicator.textContent = names.length

    ? names.join(", ") +

      (
        names.length === 1

        ? " est en train d'écrire…"

        : " sont en train d'écrire…"
      )

    : "";
}


// ==========================================
// Actualisations automatiques
// ==========================================

// Vérification des droits et des non-lus.

setInterval(()=>{

  refreshChatAccess();

},10000);


// Indicateur de saisie.

setInterval(()=>{

  refreshChatTyping();

},2500);


// Actualisation de secours si Realtime
// est momentanément indisponible.

setInterval(()=>{

  refreshChatMessages();

},15000);


document.addEventListener(
  "visibilitychange",
  ()=>{

    if(document.visibilityState === "visible"){

      refreshChatAccess();

      refreshChatMessages();
      if(profile && ['home','matches','tickets'].includes(currentPage))scheduleSupporterRefresh(100);

    }
  }
);


sb.auth.onAuthStateChange(event=>{

  if(event === "SIGNED_OUT"){

    leaveChatRoom();

    chatRooms = [];

    chatUnread.clear();homeChatPreview=null;

    updateChatNavigation();

  }
});

  // ==========================================
// ACTUALISATION DES MATCHS PROGRAMMES
// ==========================================

setInterval(()=>{

  if(
    !profile ||
    profile.must_change_password ||
    document.visibilityState !== 'visible'
  ){
    return;
  }

  if(
    currentPage === 'home' ||
    currentPage === 'matches' || currentPage === 'tickets'
  ){
    scheduleSupporterRefresh(100);
  }

},60000);
  boot().catch(error=>{console.error("Démarrage impossible",error);app.innerHTML=`<div class="card"><h1>Connexion indisponible</h1><p>Vérifie ta connexion puis réessaie.</p><button class="primary" onclick="location.reload()">Réessayer</button></div>`;});

})();



if('serviceWorker' in navigator){

  navigator
    .serviceWorker
    .register('./sw.js')
    .catch(()=>{});

}
