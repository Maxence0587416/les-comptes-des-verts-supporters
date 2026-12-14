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

  let profile=null;
  let currentPage='home';
  let appData=null;
  // Mise à jour des attributions sans toucher aux billets ou aux paiements.
  let attendanceChannel=null;
  let attendanceRefreshTimer=null;
  let dataRefreshInProgress=false;
  let dataRefreshAgain=false;

  function scheduleSupporterRefresh(delay=250){
    if(!profile || document.visibilityState==='hidden') return;
    clearTimeout(attendanceRefreshTimer);
    attendanceRefreshTimer=setTimeout(()=>refreshSupporterData(),delay);
  }

  async function refreshSupporterData(){
    if(!profile) return;
    if(dataRefreshInProgress){dataRefreshAgain=true;return;}
    dataRefreshInProgress=true;
    try{await loadData();}
    catch(error){console.error('Actualisation supporter impossible :',error);}
    finally{
      dataRefreshInProgress=false;
      if(dataRefreshAgain){dataRefreshAgain=false;scheduleSupporterRefresh(300);}
    }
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

    const matchesResult=await sb
      .from('matches')
      .select('id,name,date,opponent,stadium,venue,competition,round_number,cup_round,season,closed,ticketing_opens_at,attendance_closes_at,match_starts_at,estimated_places,confirmed_tickets,ticket_allocation_closed')
      .order('date',{ascending:true});


    const attendanceResult=await sb
      .from('match_attendance')
      .select('match_id,answer,updated_at,ticket_requested_at,ticket_status')
      .eq('supporter_id',profile.id);


    const ticketsResult=await sb
      .from('tickets')
      .select('id,match_id,date,match,tribune,price')
      .eq('supporter_id',profile.id)
      .order('date',{ascending:false});


    if(matchesResult.error){
      console.error('Erreur lecture des matchs :',matchesResult.error);
      return;
    }
    if(ticketsResult.error){
      console.error('Erreur lecture des billets :',ticketsResult.error);
      return;
    }
  
    // Récupération des médias des billets du supporter connecté
    const ownTicketIds = (ticketsResult.data || [])
      .map(ticket => ticket.id);

    let ticketMedia = [];

    if (ownTicketIds.length > 0) {
      const mediaResult = await sb
        .from('ticket_media')
        .select('ticket_id, pdf_path, ticket_image_path, qr_image_path')
        .in('ticket_id', ownTicketIds);

      if (mediaResult.error) {
        console.error(
          'Erreur de chargement des billets PDF :',
          mediaResult.error
        );
      } else {
        ticketMedia = mediaResult.data || [];
      }
    }


    const paymentsResult=await sb
      .from('payments')
      .select('id,date,amount,note')
      .eq('supporter_id',profile.id)
      .order('date',{ascending:false});


    if(paymentsResult.error){
      alert('ERREUR PAIEMENTS : '+paymentsResult.error.message);
    }


    if(attendanceResult.error){
      console.error('Erreur lecture des attributions :',attendanceResult.error);
      // Ne pas afficher de faux statuts en attente si la requête a échoué.
      return;
    }

    const att=attendanceResult.data||[];
    const tickets=ticketsResult.data||[];
    // Historique personnel, y compris les matchs clôturés masqués par RLS.
    const historyResult=await sb.rpc('verts_supporter_match_history_v514');
    const historyError=Boolean(historyResult.error);
    if(historyError) console.error('Historique personnel indisponible :',historyResult.error);
    const matches=mergePersonalMatches(matchesResult.data||[],historyError?[]:(historyResult.data||[]));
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


    appData={
      matches,
      att,
      tickets,
      ticketMedia,
      pays,
      ticketTotal,
      paid,
      remaining,
      attMap,
      historyError
    };


    if(currentPage !== 'chat' ||
       !document.getElementById('chatNavButton')){
      renderApp();
    }

    await refreshChatAccess();

  }


  /* =========================
     STRUCTURE DE L'APPLICATION
     ========================= */

  function renderApp(){

    app.innerHTML=`
      <div class="supporter-app">


        <main id="pageContent" class="page-content"></main>


        <nav class="bottom-nav">

          <button
            class="nav-item"
            data-page="home"
            onclick="changePage('home')"
          >
            <span class="nav-icon">⌂</span>
            <span>Accueil</span>
          </button>


          <button
            class="nav-item"
            data-page="matches"
            onclick="changePage('matches')"
          >
            <span class="nav-icon">⚽</span>
            <span>Matchs</span>
          </button>

         <button
  class="nav-item"
  id="chatNavButton"
  data-page="chat"
  onclick="changePage('chat')"
  hidden
>
  <span class="nav-icon chat-nav-icon">
    💬
    <span id="chatUnreadBadge"
          class="chat-unread-badge"
          hidden>0</span>
  </span>
  <span>Chat</span>
</button>

          <button
            class="nav-item"
            data-page="accounts"
            onclick="changePage('accounts')"
          >
            <span class="nav-icon">€</span>
            <span>Comptes</span>
          </button>


          <button
            class="nav-item"
            data-page="more"
            onclick="changePage('more')"
          >
            <span class="nav-icon">•••</span>
            <span>Plus</span>
          </button>

        </nav>

      </div>
    `;

    renderPage();
  }



 window.changePage=function(page){

  if(page === 'chat' && !chatRooms.length){
    page = 'home';
  }

  if(currentPage === 'chat' && page !== 'chat'){
    leaveChatRoom();
  }

  currentPage = page;

  renderPage();

  window.scrollTo({
    top:0,
    behavior:'smooth'
  });
};

  window.changeMatchFilter=function(filter){
  window.matchFilter=filter;
  renderPage();
};

  
  function renderPage(){

    const content=document.getElementById('pageContent');

    if(!content) return;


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
  }

  /* =========================
   MON BILLET
   ========================= */



function renderTicket(){
  const { tickets = [], ticketMedia = [], matches = [] } = appData;

  const todayParis = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Paris',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date());

  const availableTickets = tickets.filter(ticket => {
    const match = matches.find(m => m.id === ticket.match_id);

    return match &&
      match.date >= todayParis &&
      ticketMedia.some(media =>
        media.ticket_id === ticket.id &&
        (media.pdf_path || media.ticket_image_path)
      );
  });

  return `
    <div class="ticket-page">
      <section class="ticket-page-heading">
        <div class="section-eyebrow">ESPACE SUPPORTER</div>
        <h1>🎟️ Mon billet</h1>
        <p>Retrouve ici tes billets pour les prochains matchs.</p>
      </section>

      <section class="ticket-page-content">
        ${availableTickets.length
          ? availableTickets.map(ticket => {
              const match = matches.find(m => m.id === ticket.match_id);

              return `
                <div class="ticket-empty-state">
                  <h2>${esc(match.name)}</h2>
                  <p>📅 ${esc(match.date)}</p>
                  <p>🏟️ ${esc(ticket.tribune || 'Tribune à confirmer')}</p>
                  <p>✅ Billet disponible</p>
                </div>
              `;
            }).join('')
          : `
            <div class="ticket-empty-state">
              <span class="ticket-empty-icon">🎟️</span>
              <p>Aucun billet disponible pour le moment.</p>
            </div>
          `
        }
      </section>
    </div>
  `;
}



  /* =========================
     ACCUEIL
     ========================= */

  function renderHome(){

    const {
      matches,
      tickets,
      remaining,
      attMap
    }=appData;

    const firstName=(profile?.name||'Supporter').trim().split(' ')[0];

    // Même sélection que l'onglet « À venir », avec la date réelle.
    const nextMatch=splitPersonalMatches(matches,attMap,tickets).upcoming[0]||null;


    return `

     <section class="home-hero">

  <div class="home-welcome">

    <h1>
      Bonjour ${esc(firstName)} 👋
    </h1>

    <p>
      Bienvenue sur ton espace Verts !
    </p>

  </div>

</section>


     <section class="home-next-match">

  <div class="home-section-title">
    <h2>Prochain match</h2>
    <span>${esc(nextMatch?.competition||'Ligue 2 BKT')}</span>
  </div>

  ${
    nextMatch
    ? renderHomeMatch(nextMatch)
    : `
      <div class="empty-state">
        Aucun prochain match pour le moment.
      </div>
    `
  }

</section>


      <section class="balance-card">

        <div>
          <div class="section-eyebrow">
            MON SOLDE
          </div>

          <div class="home-money">
            ${fmt(remaining)}
          </div>

          <div class="small">
  ${remaining > 0 ? 'Reste à payer' : 'Compte à jour'}
</div>
        </div>

        <button
          class="mini-action"
          onclick="changePage('accounts')"
        >
          Voir mes comptes →
        </button>

      </section>


   
    `;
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
  if(!m.match_starts_at) return null;
  const start=new Date(m.match_starts_at);
  return Number.isFinite(start.getTime())?start:null;
}

function parisDate(now=new Date()){
  const parts=new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const get=type=>parts.find(p=>p.type===type)?.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function isPastMatch(m,now=new Date()){
  const start=getMatchStart(m);
  return start?start<=now:(!m.match_starts_at && /^\d{4}-\d{2}-\d{2}$/.test(m.date||'') && m.date<parisDate(now));
}

function isUpcomingPublishedMatch(m,now=new Date()){
  const start=getMatchStart(m), deadline=getMatchDeadline(m);
  // Les fiches prévisionnelles sans horaires ne sont pas des inscriptions.
  return m.closed!==true && !!start && start>now && !!deadline &&
    Number.isFinite(deadline.getTime()) && deadline<=start;
}

function isMatchRegistrationClosed(m){
  const now=new Date(),deadline=getMatchDeadline(m);
  return !isUpcomingPublishedMatch(m,now) || m.ticket_allocation_closed===true || now>=deadline;
}

function mergePersonalMatches(published,history){
  const byId=new Map(published.map(m=>[m.id,m]));
  for(const m of history){
    if(!isPastMatch(m)) continue;
    byId.set(m.id,{...byId.get(m.id),...m});
  }
  return [...byId.values()];
}

function splitPersonalMatches(matches,attMap,tickets,now=new Date()){
  const ticketIds=new Set(tickets.map(t=>t.match_id));
  const order=m=>getMatchStart(m)?.getTime()||Date.parse(m.date)||0;
  const upcoming=matches.filter(m=>isUpcomingPublishedMatch(m,now)).sort((a,b)=>order(a)-order(b));
  const past=matches.filter(m=>isPastMatch(m,now)&&(attMap[m.id]==='yes'||attMap[m.id]==='no'||ticketIds.has(m.id)))
    .sort((a,b)=>order(b)-order(a));
  return {upcoming,past};
}

  function renderMatches(){
    const {matches,attMap,tickets,historyError}=appData;
    const {upcoming:upcomingMatches,past:pastMatches}=splitPersonalMatches(matches,attMap,tickets);
    const currentMatchFilter=window.matchFilter||'upcoming';
    const allMatches=[...upcomingMatches,...pastMatches];
    const visibleMatches=currentMatchFilter==='past'?pastMatches:currentMatchFilter==='all'?allMatches:upcomingMatches;

    return `

      <section class="page-heading matches-heading">

        <div class="section-eyebrow">
          SAISON EN COURS
        </div>

        <h1>Mes matchs</h1>

        <p>
          Indique ta présence et retrouve l’état de tes billets.
        </p>

      </section>

    <div class="matches-tabs">

  <button
    type="button"
    class="matches-tab ${currentMatchFilter==='upcoming'?'active':''}"
    onclick="changeMatchFilter('upcoming')"
    >
    À venir (${upcomingMatches.length})
  </button>

  <button
    type="button"
    class="matches-tab ${currentMatchFilter==='past'?'active':''}"
    onclick="changeMatchFilter('past')"
    >
    Passés (${pastMatches.length})
  </button>

  <button
    type="button"
    class="matches-tab ${currentMatchFilter==='all'?'active':''}"
    onclick="changeMatchFilter('all')"
    >
    Tous (${allMatches.length})
  </button>

</div>

      ${historyError && currentMatchFilter!=='upcoming' ? '<div class="empty-state">Historique incomplet : actualise les données.</div>' : ''}
      <section class="section-block matches-list">

        ${
          visibleMatches.length
          ? visibleMatches
              .map(m=>renderMatchCard(m,false))
              .join('')
          : `
            <div class="empty-state">
              ${currentMatchFilter==='past'?'Aucun match passé dans ton historique.':'Aucun match disponible pour le moment.'}
            </div>
          `
        }

      </section>
      
<button
  type="button"
  class="asse-calendar-fab"
  onclick="openAsseCalendar()"
  aria-label="Afficher le calendrier de l'ASSE"
  title="Calendrier ASSE 2026-2027"
>
  <svg width="26" height="26" viewBox="0 0 24 24"
       fill="none" stroke="currentColor"
       stroke-width="2" stroke-linecap="round"
       stroke-linejoin="round" aria-hidden="true">
    <rect x="3" y="5" width="18" height="16" rx="2"/>
    <path d="M16 3v4M8 3v4M3 10h18"/>
    <path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01"/>
  </svg>
</button>
    `;
  }

  window.openAsseCalendar = function() {
  if (document.getElementById('asse-calendar-modal')) return;

  const modal = document.createElement('div');
  modal.id = 'asse-calendar-modal';
  modal.className = 'asse-calendar-modal';

  modal.innerHTML = `
    <div class="asse-calendar-panel"
         role="dialog"
         aria-modal="true"
         aria-label="Calendrier ASSE 2026-2027">

      <div class="asse-calendar-handle"></div>

      <div class="asse-calendar-header">
        <div>
          <h2>📅 Calendrier ASSE 26-27</h2>
          <p>Ligue 2 BKT · Saison 2026-2027</p>
        </div>

        <button type="button"
                class="asse-calendar-close"
                onclick="closeAsseCalendar()"
                aria-label="Fermer le calendrier">✕</button>
      </div>

      <div class="asse-calendar-image-container">
        <img
          src="ASSE%2026-27.png"
          alt="Calendrier officiel ASSE saison 2026-2027"
          class="asse-calendar-image"
        >
      </div>

      <p class="asse-calendar-hint">
        🔍 Agrandis l'image avec deux doigts pour lire les journées.
      </p>
    </div>
  `;

  modal.addEventListener('click', function(event) {
    if (event.target === modal) {
      closeAsseCalendar();
    }
  });

  document.body.appendChild(modal);
};

window.closeAsseCalendar = function() {
  document.getElementById('asse-calendar-modal')?.remove();
};
  

function getTeamLogo(teamName){

  const name=(teamName||'').toLowerCase();

  const logos={
    'clermont':'logos/clermont-foot.webp',
    'grenoble':'logos/logo-grenoble.webp',
    'montpellier':'logos/logo-montpelier.webp',
    'montpelier':'logos/logo-montpelier.webp',
    'monptelier':'logos/logo-montpelier.webp',
    'rodez':'logos/rodez-logo.webp',
    'nantes':'logos/Nantes-Logo.webp',
    'laval':'logos/logo-stade-lavallois.webp',
    'nancy':'logos/logo-as-nancy.webp',
    'boulogne':'logos/logo-boulogne.webp',
    'dunkerque':'logos/logo-Dunkerque.webp',
    'metz':'logos/fc-metz-logo.webp',
    'sochaux':'logos/sochaux-logo.webp',
    'guingamp':'logos/guingamp-logo.webp',
    'red star':'logos/Red-Star-FC-logo.webp',
    'annecy':'logos/Logo-Annecy-foot.webp',
    'dijon':'logos/dijon-logo.webp',
    'reims':'logos/Stade-de-Reims-logo.webp',
    'pau':'logos/logo-pau.webp',
    'villefranche':'logos/villefranche-beaujolais.webp'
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
      logo:cup?'CDF.png':'Logo Ligue 2 BKT vert et noir.png',
      name:cup?'Coupe de France':'Ligue 2 BKT',
      round
    };
  }

  function renderMatchVisual(m){
    const comp=getCompetitionPresentation(m);
    const opponent=m.opponent||String(m.name||'').replace(/^ASSE\s*[-–]\s*/i,'').trim()||'Adversaire à confirmer';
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
    }).format(date):isPastMatch(m)?'Heure non renseignée':'Heure à confirmer';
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
              <img src="logos/LogoASSE.webp" alt="AS Saint-Étienne" loading="lazy">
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

  function renderHomeMatch(m){
    if(!m)return '<div class="empty-state">Aucun prochain match pour le moment.</div>';
    return `
      <div class="home-match-card verts-match-card-home">
        ${renderMatchVisual(m)}
        <button type="button" class="home-match-button"
                onclick="changePage('matches')">
          🎟️ Voir le match <span aria-hidden="true">›</span>
        </button>
      </div>
    `;
  }

  window.editMatchChoice = function(matchId) {
  window.editingMatchChoice = matchId;
  renderPage();
};

window.cancelMatchChoiceEdit = function() {
  window.editingMatchChoice = null;
  renderPage();
};

  const collapsedMatchCards = new Set();

window.toggleMatchCard = function(matchId) {
  if (collapsedMatchCards.has(matchId)) {
    collapsedMatchCards.delete(matchId);
  } else {
    collapsedMatchCards.add(matchId);
  }
  renderPage();
};
  
  function renderMatchCard(m,compact=false){

    const {tickets,attMap}=appData;

    const attendance=appData.att?.find(a=>a.match_id===m.id);
    const ticketStatus=attendance?.ticket_status||'pending';
    
    const opponentLogo=getTeamLogo(m.opponent);
    
 const deadline = getMatchDeadline(m);

const expired = isMatchRegistrationClosed(m);


    const ticket=tickets.find(
      t=>t.match_id===m.id
    );


    const matchDate=m.match_starts_at
      ? new Date(m.match_starts_at)
          .toLocaleString(
            'fr-FR',
            {
              dateStyle:'short',
              timeStyle:'short'
            }
          )
      : m.date||'';


    return `
    <article class="match-card verts-match-card ${compact?'compact':''} ${collapsedMatchCards.has(m.id)?'is-collapsed':''}">

  <button
    type="button"
    class="match-collapse-toggle"
    onclick="toggleMatchCard('${m.id}')"
    aria-expanded="${!collapsedMatchCards.has(m.id)}"
    aria-label="${collapsedMatchCards.has(m.id)?'Déplier':'Réduire'} le match"
  >
    <span class="match-collapse-summary">
      ${esc(m.name || 'ASSE - ' + (m.opponent || 'Adversaire'))}
    </span>
    <span class="match-collapse-symbol">
      ${collapsedMatchCards.has(m.id)?'+':'−'}
    </span>
  </button>

  ${renderMatchVisual(m)}
        <div class="match-top verts-match-top">
          ${attMap[m.id]==='yes'
            ? '<span class="answer-badge yes-answer">Présent</span>'
            : attMap[m.id]==='no'
              ? '<span class="answer-badge no-answer">Absent</span>'
              : ticket ? '<span class="answer-badge yes-answer">Billet enregistré</span>'
              : expired ? '<span class="match-badge">Inscriptions terminées</span>'
              : '<span class="match-badge">Répondre au match</span>'}
        </div>
        ${
          !expired
          ? `

          
${attMap[m.id] && window.editingMatchChoice !== m.id
  ? `
    <div class="match-choice-confirmation">
      <div class="match-choice-icon">
        ${attMap[m.id] === 'yes' ? '✓' : '−'}
      </div>

      <strong>
        ${attMap[m.id] === 'yes'
          ? 'Je serai présent !'
          : 'Je ne pourrai pas venir'}
      </strong>

      <p>Ta réponse a bien été enregistrée.</p>

      <button
        type="button"
        class="match-choice-edit"
        onclick="editMatchChoice('${m.id}')"
      >
        ✎ Modifier mon choix
      </button>
    </div>
  `
  : `
    <div class="actions match-choice-actions">
      <button
        type="button"
        class="btn yes"
        onclick="answer('${m.id}','yes')"
      >
        ✓ Je veux y aller
      </button>

      <button
        type="button"
        class="btn no"
        onclick="answer('${m.id}','no')"
      >
        Je ne peux pas y aller
      </button>
    </div>

    ${attMap[m.id] ? `
      <button
        type="button"
        class="match-choice-cancel"
        onclick="cancelMatchChoiceEdit()"
      >
        Annuler la modification
      </button>
    ` : ''}
  `}

            ${
              deadline
              ? `
                <div class="deadline">
                  Réponse jusqu'au
                  ${deadline.toLocaleString(
                    'fr-FR',
                    {
                      dateStyle:'short',
                      timeStyle:'short'
                    }
                  )}
                </div>
              `
              : ''
            }

          `
          : !ticket && attMap[m.id] !== 'yes'
? `
    <div class="ticket-status">

      <strong>🔒 Inscriptions terminées</strong>

      <span>
        ${attMap[m.id] === 'no'
          ? 'Tu as indiqué que tu ne pouvais pas venir.'
          : 'La période des inscriptions est terminée.'}
      </span>

    </div>
  `
: ticket && (!attendance || ticketStatus==='assigned')
          ? `
            <div class="ticket-status success">
              <strong>✓ Billet enregistré</strong>
              <span>
                ${esc(ticket.tribune||'Tribune non renseignée')}
                ·
                ${fmt(ticket.price)}
              </span>
            </div>
          `
          : `
            ${
  ticketStatus==='assigned'
    ? `
      <div class="ticket-status success">
        <strong>🎟️ Billet attribué</strong>
        <span>
          Ta place est confirmée pour ce match.
        </span>
      </div>
    `
    : ticketStatus==='no_ticket'
      ? `
        <div class="ticket-status">
          <strong>❌ Aucun billet disponible</strong>
          <span>
            Désolé, aucun billet n'est disponible pour cette rencontre.
          </span>
        </div>
      `
      : `
        <div class="ticket-status waiting">
          <strong>⏳ Billet en attente</strong>
          <span>
            Ta demande a bien été prise en compte.
          </span>
        </div>
      `
}
          `
        }

      </article>
    `;
  }



  /* =========================
     COMPTES
     ========================= */

  window.filterHistory=function(type,button){

  document
    .querySelectorAll('.history-tab')
    .forEach(tab=>tab.classList.remove('active'));

  button.classList.add('active');

  document
    .querySelectorAll('.account-history-list .history-card')
    .forEach(card=>{

      if(type==='all' || card.dataset.type===type){
        card.style.display='flex';
      }else{
        card.style.display='none';
      }

    });

};
  
  function renderAccounts(){

  const {
    tickets,
    pays,
    ticketTotal,
    paid
  }=appData;

  const totalDue=ticketTotal;
  const balance=totalDue-paid;

  let balanceLabel='Compte à jour';
  let balanceClass='is-ok';
  let balanceAmount=fmt(0);

  if(balance>0){
    balanceLabel='À régler';
    balanceClass='is-due';
    balanceAmount=fmt(balance);
  }else if(balance<0){
    balanceLabel='À rembourser';
    balanceClass='is-refund';
    balanceAmount=fmt(Math.abs(balance));
  }

  const history=[
    ...tickets.map(t=>({
      type:'ticket',
      icon:'🎟️',
      title:t.match||'Billet de match',
      detail:t.tribune||'Tribune à confirmer',
      date:t.date||'',
      amount:Number(t.price||0)
    })),

    ...pays.map(p=>({
      type:'payment',
      icon:'€',
      title:p.note||'Paiement',
      detail:'Paiement enregistré',
      date:p.date||'',
      amount:-Number(p.amount||0)
    }))
  ].sort((a,b)=>
    String(b.date||'').localeCompare(String(a.date||''))
  );

  return `

    <section class="accounts-heading"></section>

    <section class="account-balance-card ${balanceClass}">

      <div class="account-balance-label">
        Mon solde actuel
      </div>

      <div class="account-balance-amount">
        ${balanceAmount}
      </div>

      <div class="account-balance-status">
        ${balanceLabel}
      </div>

    </section>


    <section class="account-detail-card">

      <div class="account-detail-title">
        Détail de mon compte
      </div>


      <div class="account-detail-row">
        <span>Total des billets</span>
        <strong>${fmt(ticketTotal)}</strong>
      </div>



      <div class="account-detail-row account-detail-total">
        <span>Total à payer</span>
        <strong>${fmt(totalDue)}</strong>
      </div>


      <div class="account-detail-row account-payment-row">
        <span>Total des paiements</span>
        <strong>${fmt(paid)}</strong>
      </div>



      <div class="account-detail-row account-final-row ${balanceClass}">
        <span>
          ${
            balance>0
            ? 'Solde restant'
            : balance<0
            ? 'À me rembourser'
            : 'Solde restant'
          }
        </span>

        <strong>${balanceAmount}</strong>
      </div>

    </section>


    <section class="account-history-section">

      <div class="account-history-heading">

        <div>
          <div class="section-eyebrow">
            MES OPÉRATIONS
          </div>

          <h2>Historique</h2>
        </div>

        <span class="history-count">
          ${history.length}
        </span>

      </div>


   <div class="history-tabs">
  <button
    class="history-tab active"
    onclick="filterHistory('all',this)"
  >
    Tous
  </button>

  <button
    class="history-tab"
    onclick="filterHistory('ticket',this)"
  >
    Billets
  </button>

  <button
    class="history-tab"
    onclick="filterHistory('payment',this)"
  >
    Paiements
  </button>
</div>


      <div class="account-history-list">

        ${
          history.length
          ? history.map(item=>`

             <article class="history-card" data-type="${item.type}">

                <div class="history-icon ${item.type}">
                  ${item.icon}
                </div>

                <div class="history-content">

                  <strong>
                    ${esc(item.title)}
                  </strong>

                  <span>
                    ${esc(item.detail)}
                  </span>

                  ${
                    item.date
                    ? `<small>${esc(item.date)}</small>`
                    : ''
                  }

                </div>

                <div class="history-amount ${item.amount<0?'payment':''}">
                  ${
                    item.amount<0
                    ? '- '+fmt(Math.abs(item.amount))
                    : '+ '+fmt(item.amount)
                  }
                </div>

              </article>

            `).join('')
          : `
              <div class="empty-state">
                Aucune opération enregistrée pour le moment.
              </div>
            `
        }

      </div>

    </section>

  `;
}


  /* =========================
     PLUS
     ========================= */

  function renderMore(){

    return `

      <section class="page-heading more-heading">

        <div class="section-eyebrow">
          MON ESPACE
        </div>

        <h1>Plus</h1>

      </section>


      <section class="profile-card">

        <div class="profile-avatar">
          ${esc(
            (profile.name||'?')
              .charAt(0)
              .toUpperCase()
          )}
        </div>

        <div>

          <strong>
            ${esc(profile.name)}
          </strong>

          <span>
            ${esc(profile.email||'')}
          </span>

        </div>

      </section>


      <section class="more-list">

        <button
          class="more-row"
          onclick="changePage('matches')"
        >
          <span>⚽ Mes matchs</span>
          <b>›</b>
        </button>


        <button
          class="more-row"
          onclick="changePage('accounts')"
        >
          <span>🎟️ Mes billets et comptes</span>
          <b>›</b>
        </button>

        <button
          id="enableNotifications"
          class="more-row"
        >
          <span>🔔 Activer les notifications</span>
          <b>›</b>
        </button>

        <button
          id="refreshData"
          class="more-row"
        >
          <span>↻ Actualiser mes données</span>
          <b>›</b>
        </button>


        <button
          id="logout"
          class="more-row logout-row"
        >
          <span>Déconnexion</span>
          <b>›</b>
        </button>

      </section>
    `;
  }



  function bindMore(){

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

      refresh.onclick=async()=>{
        await loadData();
      };
    }


    const logout=document.getElementById('logout');

    if(logout){

      logout.onclick=async()=>{

        await sb.auth.signOut();

        if(attendanceChannel){sb.removeChannel(attendanceChannel);attendanceChannel=null;}
        clearTimeout(attendanceRefreshTimer);
        profile=null;
        appData=null;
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

if(isMatchRegistrationClosed(match)){

  alert(
    'Les inscriptions sont terminées pour ce match.'
  );

  await loadData();

  return;
}
    
    const previous=appData?.att?.find(a=>a.match_id===matchId);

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
      new Date(room.expires_at).getTime() > Date.now()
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

    await refreshChatUnread();

    if(currentPage === "chat" && !chatRoomId){
      renderChatPage();
    }

  }catch(error){

    console.error("Erreur accès chat :",error.message);

    chatRooms = [];
    leaveChatRoom();

    if(currentPage === "chat"){
      currentPage = "home";
      renderPage();
    }

    updateChatNavigation();

  }finally{

    chatAccessBusy = false;

  }
}


// ==========================================
// Affichage conditionnel dans la navigation
// ==========================================

function updateChatNavigation(){

  const button = document.getElementById(
    "chatNavButton"
  );

  const badge = document.getElementById(
    "chatUnreadBadge"
  );

  if(button){
    button.hidden = chatRooms.length === 0;
  }

  const total = chatRooms.reduce(
    (sum,room) =>
      sum + (chatUnread.get(room.match_id) || 0),
    0
  );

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
  }
}


// ==========================================
// Compteur des messages non lus
// ==========================================

async function refreshChatUnread(){

  if(!profile) return;

  const supporterId = profile.id;

  for(const room of [...chatRooms]){

    const pref = await sb
      .from("match_chat_preferences")
      .select("last_read_message_id")
      .eq("match_id",room.match_id)
      .eq("supporter_id",supporterId)
      .maybeSingle();

    if(pref.error) continue;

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
    }
  }

  updateChatNavigation();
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

      <h1>💬 Chat</h1>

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

            <span class="chat-room-avatar">💬</span>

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

    <section class="verts-chat-page">

      <div class="chat-header">

        <button id="chatBack"
                class="chat-icon-button"
                aria-label="Retour">
          ‹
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
                aria-label="Notifications">

          ${chatPreference?.muted ? "🔕" : "🔔"}

        </button>

      </div>

      <div class="chat-expiry">

        ⏳ Conversation disponible jusqu'au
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

      <div id="chatMessageList"
           class="chat-message-list">
      </div>

      <div id="chatTypingIndicator"
           class="chat-typing-indicator"
           aria-live="polite">
      </div>

      <form id="chatComposer"
            class="chat-composer">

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

          ➤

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

      sendChatMessage();

    };

  document.getElementById("chatInput").oninput =
    event => {

      chatDraft = event.target.value;

      signalChatTyping();

    };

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

      ? chatMessages.map(message => {

          const mine =
            message.supporter_id === profile.id;

          const name =
            names.get(message.supporter_id)
            || "Supporter";

          return `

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

                <div class="chat-message-text">
                  ${esc(message.message)}
                </div>

                <div class="chat-message-meta">

                  <span>
                    ${esc(formatChatTime(
                      message.created_at
                    ))}
                  </span>

                  ${
                    mine
                    ? `<button
                        type="button"
                        class="chat-delete-message"
                        data-delete-message="${esc(message.id)}"
                        aria-label="Supprimer le message">
                        🗑
                       </button>`
                    : ""
                  }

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

    const {error} = await sb
      .from("match_chat_messages")
      .insert({

        match_id:matchId,

        supporter_id:profile.id,

        message:text

      });

    if(error) throw error;

    if(generation !== chatGeneration) return;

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

      button.textContent = muted ? "🔕" : "🔔";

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

    }
  }
);


sb.auth.onAuthStateChange(event=>{

  if(event === "SIGNED_OUT"){

    leaveChatRoom();

    chatRooms = [];

    chatUnread.clear();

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
    currentPage === 'matches'
  ){
    scheduleSupporterRefresh(100);
  }

},60000);
  boot();

})();



if('serviceWorker' in navigator){

  navigator
    .serviceWorker
    .register('./sw.js')
    .catch(()=>{});

}
