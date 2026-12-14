/* Kongu Brilliance — official-textbook alignment for every board.
   Looks up the CURRENT official chapter list live (Google-grounded AI), caches it,
   and gives every generator a strict "follow this textbook chapter" rule. */
(function(){
  var BOOKS={
    "CBSE":"the latest NCERT textbook prescribed by CBSE for the current session (2026-27). Note NCERT's new books: Classes 6-8 Science = 'Curiosity', Maths = 'Ganita Prakash' (Parts I & II); Class 9 Science = 'Exploration', Maths = 'Ganita Manjari' (Part I); Class 10-12 = current rationalised NCERT books",
    "ICSE":"the current CISCE ICSE/ISC syllabus and its standard textbooks (e.g. Selina Concise / Frank)",
    "Tamil Nadu State Board":"the current Tamil Nadu Samacheer Kalvi textbook published by TNSCERT / TN Textbook and Educational Services Corporation",
    "Kerala State Board":"the current SCERT Kerala textbook",
    "Karnataka State Board":"the current Karnataka KTBS / DSERT textbook",
    "Andhra/Telangana State Board":"the current SCERT Andhra Pradesh / Telangana textbook",
    "Maharashtra State Board":"the current Maharashtra Balbharati textbook",
    "IB / IGCSE":"the current Cambridge IGCSE / IB syllabus document",
    "State Board":"the current official State Board textbook"
  };
  function book(b){return BOOKS[b]||("the current official "+b+" textbook");}
  function key(){return "kbsyl_"+[].slice.call(arguments).join("|").toLowerCase();}
  function cget(k){try{var v=JSON.parse(localStorage.getItem(k));if(v&&Date.now()-v.t<30*864e5)return v.d;}catch(e){}return null;}
  function cset(k,d){try{localStorage.setItem(k,JSON.stringify({t:Date.now(),d:d}));}catch(e){}}
  function parse(t){t=String(t).replace(/\x60{3}(json)?/g,"").trim();var a=t.indexOf("{");if(a<0)throw new Error("No JSON in AI reply");
    for(var e=t.length;e>a;e=t.lastIndexOf("}",e-1)){var end=t.lastIndexOf("}",e);if(end<=a)break;try{return JSON.parse(t.slice(a,end+1));}catch(x){}e=end;}
    throw new Error("Could not read AI reply");}
  async function ask(prompt){try{return await ask1(prompt);}catch(e){await new Promise(function(r){setTimeout(r,2500)});return ask1(prompt);}}
  async function ask1(prompt){
    var r=await fetch("/api/llm",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({ground:true,temperature:0.1,json:false,mode:"paper",
      messages:[{role:"system",content:"You are a meticulous Indian school-syllabus researcher. Use web search to check the OFFICIAL current textbook. Never guess. Reply with JSON only."},{role:"user",content:prompt}]})});
    var j=await r.json().catch(function(){return{}});if(!r.ok)throw new Error(j.error||("AI "+r.status));return {data:parse(j.text),grounded:!!j.grounded};
  }
  /* Official chapter list for board + class + subject */
  async function chapters(b,c,s,force){
    var k=key("ch",b,c,s);if(!force){var hit=cget(k);if(hit)return hit;}
    var res=await ask("Search the web and give the EXACT chapter list of "+book(b)+" for "+c+" "+s+" (current academic session 2026-27), in textbook order, with the exact official chapter titles. If the subject has several books/parts (e.g. Part I and Part II, or Physics/Chemistry/Biology), include all, prefixing the part. Return JSON {\"book\":\"exact textbook name\",\"session\":\"2026-27\",\"source\":\"site you verified\",\"chapters\":[{\"no\":\"1\",\"title\":\"\"}]}");
    var out={book:res.data.book||"",source:res.data.source||"",grounded:res.grounded,chapters:(res.data.chapters||[]).filter(function(x){return x&&x.title;})};
    if(out.chapters.length)cset(k,out);return out;
  }
  /* Official section headings / learning content of one chapter */
  async function outline(b,c,s,ch){
    var k=key("ol",b,c,s,ch);var hit=cget(k);if(hit)return hit;
    var res=await ask("Search the web and give the official section/sub-topic structure of the chapter \""+ch+"\" in "+book(b)+" for "+c+" "+s+" (2026-27). List every numbered section and sub-section exactly as in the textbook, plus the activities and in-text features named in that chapter. Return JSON {\"chapter\":\"\",\"sections\":[\"1.1 ...\",\"1.2 ...\"],\"activities\":[\"Activity ...\"],\"keyTerms\":[\"...\"]}");
    var out={sections:res.data.sections||[],activities:res.data.activities||[],keyTerms:res.data.keyTerms||[],grounded:res.grounded};
    if(out.sections.length)cset(k,out);return out;
  }
  /* Strict alignment rule to paste into every generation prompt */
  function rule(b,c,s,ch,info,ol){
    var r="TEXTBOOK ALIGNMENT (mandatory): Follow "+(info&&info.book?("the official textbook '"+info.book+"'"):book(b))+" for "+b+" "+c+" "+s+", chapter \""+ch+"\". Use the textbook's own chapter title, section order, terminology, definitions, notation, units, examples style and in-text activities. Cover EVERY section of this chapter and nothing from other chapters or higher classes.";
    if(ol&&ol.sections&&ol.sections.length)r+=" The official sections of this chapter are: "+ol.sections.join("; ")+". Organise the content in exactly this order."+(ol.activities&&ol.activities.length?" Textbook activities: "+ol.activities.join("; ")+".":"")+(ol.keyTerms&&ol.keyTerms.length?" Key terms used by the textbook: "+ol.keyTerms.join(", ")+".":"");
    r+=" Anything beyond this textbook must be clearly labelled 'Enrichment (beyond textbook)'. If unsure whether something is in the syllabus, leave it out.";
    return r;
  }
  /* Wire a <input> chapter box to a 'Load official chapters' dropdown */
  function attach(opts){
    var inp=document.getElementById(opts.input);if(!inp||inp.dataset.kbsyl)return;inp.dataset.kbsyl=1;
    var wrap=document.createElement("div");wrap.style.cssText="display:flex;gap:6px;align-items:center;margin-top:6px;flex-wrap:wrap";
    var btn=document.createElement("button");btn.type="button";btn.textContent="📚 Load official chapters";btn.style.cssText="padding:6px 10px;border-radius:8px;border:1px solid #c5cae9;background:#eef1ff;color:#1a237e;font-weight:700;cursor:pointer;font-size:.8em";
    var sel=document.createElement("select");sel.hidden=true;sel.style.cssText="flex:1;min-width:180px;padding:6px;border-radius:8px;border:1px solid #c5cae9;font-size:.85em";
    var note=document.createElement("div");note.style.cssText="width:100%;font-size:.75em;color:#5d6476";
    wrap.appendChild(btn);wrap.appendChild(sel);wrap.appendChild(note);inp.parentNode.insertBefore(wrap,inp.nextSibling);
    async function load(force){var b=opts.board(),c=opts.cls(),s=opts.subject();
      if(!b||!c||!s){note.textContent="Pick board, class and subject first.";return;}
      btn.disabled=true;note.textContent="Checking the official "+b+" textbook online…";
      try{var info=await chapters(b,c,s,force);window.KB_SYL=info;
        if(!info.chapters.length){note.textContent="Could not find the chapter list — type the chapter name.";}
        else{sel.innerHTML='<option value="">— choose chapter —</option>'+info.chapters.map(function(x){var t=(x.no?("Ch "+x.no+": "):"")+x.title;return '<option value="'+t.replace(/"/g,"&quot;")+'">'+t.replace(/</g,"&lt;")+'</option>';}).join("");sel.hidden=false;
          note.innerHTML="Book: <b>"+(info.book||"official textbook").replace(/</g,"&lt;")+"</b>"+(info.grounded?" · verified online":" · <span style='color:#b8791a'>not web-verified — check with the textbook</span>")+(info.source?" · "+String(info.source).replace(/</g,"&lt;"):"")+' · <a href="#" style="color:#1a237e">refresh</a>';
          note.querySelector("a").onclick=function(e){e.preventDefault();load(true);};}
      }catch(e){note.textContent="Could not load chapters: "+e.message;}
      btn.disabled=false;}
    btn.onclick=function(){load(false);};
    sel.onchange=function(){if(sel.value){inp.value=sel.value;inp.dispatchEvent(new Event("change"));}};
  }
  window.KBSyllabus={book:book,chapters:chapters,outline:outline,rule:rule,attach:attach};
})();
