// Load the current, branch-specific menu before running the original ZIP UI.
(async()=>{
  try {
    const city=location.hash.slice(1)==='makkah'?'makkah':'madinah';
    const response=await fetch('/api/store/menu?city='+city,{cache:'no-store'});
    const data=await response.json();
    if(!response.ok)throw new Error(data.error||'Menu unavailable');
    window.MENU=data.menu;
    const script=document.createElement('script');script.src='js/app.js';document.body.append(script);
  } catch {
    document.body.replaceChildren();
    const box=document.createElement('div');box.style.cssText='padding:40px;font:20px sans-serif;color:#a31c20';
    box.textContent='The menu could not load. Please refresh and try again. تعذر تحميل القائمة، يرجى المحاولة مرة أخرى.';
    const retry=document.createElement('button');retry.textContent='Retry / إعادة المحاولة';retry.onclick=()=>location.reload();box.append(document.createElement('br'),retry);document.body.append(box);
  }
})();
