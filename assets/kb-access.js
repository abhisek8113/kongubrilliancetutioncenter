/* Kongu Brilliance — feature access control for the Exam Portal tools.
   Every learning / exam tool lives inside the Exam Portal. A user can open a tool
   only if they are logged in AND their profile grants that feature.
   profiles.features (text[]) = explicit list set by an admin; NULL = role defaults. */
(function(){
  var KB_URL="https://jpngmqyidbuzbzqbsyhp.supabase.co";
  var KB_ANON="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpwbmdtcXlpZGJ1emJ6cWJzeWhwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzY3NTk4MDcsImV4cCI6MjA5MjMzNTgwN30.Ol1NDfCM-BNEuI-MTpvl0bHrTPHxwzRuqJ9LTU6d8SA";
  var FEATURES=[
    ["learn","📘 Learn a Topic"],
    ["qpaper","📝 Question Paper Pro"],
    ["oexam","⏱ Online Exam"],
    ["ldash","📊 Learning Dashboard"],
    ["studio","📖 Study Book & Paper Studio"]
  ];
  var DEFAULTS={admin:["learn","qpaper","oexam","ldash","studio"],evaluator:["learn","qpaper","studio"],student:["learn","oexam","ldash"]};
  function allowed(p,f){if(!p)return false;if(p.role==="admin")return true;var list=Array.isArray(p.features)?p.features:(DEFAULTS[p.role]||DEFAULTS.student);return list.indexOf(f)>=0;}
  function myList(p){if(!p)return[];if(p.role==="admin")return DEFAULTS.admin.slice();return Array.isArray(p.features)?p.features.slice():(DEFAULTS[p.role]||DEFAULTS.student).slice();}
  /* gate(feature|[features]): hide page until the logged-in user is allowed */
  function gate(feat){
    var html=document.documentElement;html.style.visibility="hidden";
    var feats=[].concat(feat);
    function block(msg){if(!document.body){document.addEventListener("DOMContentLoaded",function(){block(msg)});return;}html.style.visibility="visible";document.body.innerHTML='<div style="font-family:system-ui,Arial;max-width:520px;margin:12vh auto;padding:28px;border:1px solid #e3e6f0;border-radius:16px;text-align:center"><div style="font-size:2.2em">🔒</div><h2 style="color:#1a237e;margin:8px 0">'+msg+'</h2><p style="color:#5d6476">This tool is part of the Kongu Brilliance Exam Portal. Access is given by the admin.</p><a href="/exam-portal.html" style="display:inline-block;margin-top:10px;background:#f5c842;color:#14206b;font-weight:800;padding:11px 18px;border-radius:10px;text-decoration:none">Go to Exam Portal login</a></div>';}
    function run(){
      if(!window.supabase){block("Could not load login");return;}
      var sb=window.supabase.createClient(KB_URL,KB_ANON);
      sb.auth.getSession().then(function(r){var s=r.data&&r.data.session;
        if(!s){block("Please log in first");return;}
        sb.from("profiles").select("*").eq("id",s.user.id).single().then(function(q){
          var p=q.data;if(!p){block("Profile not found");return;}
          var ok=feats.some(function(f){return allowed(p,f);});
          if(!ok){block("You don't have access to this tool yet");return;}
          window.KB_USER=p;html.style.visibility="visible";
          document.dispatchEvent(new CustomEvent("kb-access",{detail:{profile:p,features:myList(p)}}));
        },function(){block("Could not check access");});
      });
    }
    if(window.supabase)run();else{var sc=document.createElement("script");sc.src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";sc.onload=run;sc.onerror=function(){block("Could not load login");};document.head.appendChild(sc);}
  }
  var OWNER="abhisekmurugesan@gmail.com";
  function isOwner(email){return String(email||"").trim().toLowerCase()===OWNER;}
  window.KBAccess={FEATURES:FEATURES,DEFAULTS:DEFAULTS,allowed:allowed,myList:myList,gate:gate,OWNER:OWNER,isOwner:isOwner};
})();
