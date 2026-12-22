"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark,
  Check,
  Copy,
  ExternalLink,
  Sparkles,
  X,
} from "lucide-react";

interface BookmarkletModalProps {
  open: boolean;
  onClose: () => void;
}

export function buildBookmarkletCode(targetUrl: string): string {
  const normalizedTarget = targetUrl.endsWith("/") ? targetUrl : `${targetUrl}/`;
  const safeTarget = JSON.stringify(normalizedTarget);
  // Open target tab SYNCHRONOUSLY inside click gesture so Opera/Chrome popup blockers never block it!
  // Finds the Away team tab directly by text from document.title (works for <div>, <span>, <li>, <button>, <a>!),
  // clicks it, waits for table update, and guarantees BOTH Home and Away are captured.
  const fnBody = `(async()=>{const o=${safeTarget};const win=window.open('about:blank','_blank');if(win){try{win.document.title='VolleyRate: Veriler okunuyor...';win.document.body.innerHTML='<p style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:32px;margin:0;height:100vh">VolleyRate: Her iki takımın istatistikleri okunuyor, lütfen bekleyin...</p>';}catch(_){}}try{const clean=s=>(s||'').replace(/[\\u2190-\\u21ff\\u25a0-\\u25ff]/g,'').replace(/\\s+/g,' ').trim();const norm=s=>clean(s).toLocaleLowerCase('tr-TR');const wait=ms=>new Promise(r=>setTimeout(r,ms));const readTbl=(tbl)=>{const rows=[];tbl.querySelectorAll('tr').forEach(tr=>{const cells=[...tr.querySelectorAll('th,td')].map(td=>{let txt=clean(td.innerText||td.textContent);const hasL=[...td.querySelectorAll('span,div,i,b,small,em')].some(el=>clean(el.textContent)==='L');if(hasL&&!/\\bL\\b/.test(txt))txt+=' L';return txt;});if(cells.length>=8)rows.push(cells.join('\\t'));});return rows;};const getStatTbls=()=>[...document.querySelectorAll('table')].filter(t=>readTbl(t).length>=3);const namesFromTitle=()=>{const raw=(document.title||'').replace(/\\|.*$/,'').replace(/\\s*-\\s*(VolleyStation|Vodafone|Sultanlar|\\d{4}).*$/i,'').trim();const m=raw.split(/\\s+(?:vs\\.?|–|—|-)\\s+/i).map(clean).filter(x=>x.length>=2);return m.length>=2?[m[0],m[1]]:['',''];};const findByText=(name,tbl)=>{if(!name)return null;const target=norm(name);const topT=tbl.getBoundingClientRect().top;const hits=[...document.querySelectorAll('button,a,li,div,span,[role="tab"]')].filter(el=>{if(el.offsetParent===null||el.children.length>3)return false;const r=el.getBoundingClientRect();if(r.top>=topT||topT-r.top>400||r.height===0||r.height>90)return false;const t=norm(el.innerText||el.textContent);return t===target;});return hits.length>0?hits[hits.length-1]:null;};const findTeamTabs=(tbl)=>{const ignore=/^(all\\s*sets|tüm\\s*setler|set\\s*\\d+|scoresheet|stats|istatistik|summary|özet|play\\s*by\\s*play|all|hepsi|0\\s*bayt|player\\s*statistics)$/i;const topT=tbl.getBoundingClientRect().top;let node=tbl.parentElement;for(let d=0;d<7&&node;d++){const boxes=[...node.querySelectorAll('div,ul,nav,[role="tablist"]')];for(const box of boxes){const btns=[...box.querySelectorAll('button,a,li,[role="tab"],div,span')].filter(b=>{if(b.offsetParent===null||b.children.length>2)return false;const t=clean(b.innerText||b.textContent);if(t.length<2||t.length>40||ignore.test(t)||/^\\d+$/.test(t))return false;const r=b.getBoundingClientRect();return r.top<topT&&topT-r.top<360&&r.height>18&&r.height<80;});const uniq=[];for(const b of btns){const t=clean(b.innerText||b.textContent);if(!uniq.some(u=>norm(u.t)===norm(t)))uniq.push({el:b,t,r:b.getBoundingClientRect()});}if(uniq.length===2&&Math.abs(uniq[0].r.top-uniq[1].r.top)<28){return uniq[0].r.left<=uniq[1].r.left?[uniq[0].el,uniq[1].el]:[uniq[1].el,uniq[0].el];}}node=node.parentElement;}return null;};const clickEl=(el)=>{if(!el)return;try{el.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));}catch(_){}try{el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));}catch(_){}try{el.click();}catch(_){}};const waitChange=async(prevText)=>{for(let i=0;i<22;i++){await wait(150);const cur=getStatTbls();if(cur[0]){const txt=readTbl(cur[0]).join('\\n');if(txt&&txt!==prevText)return txt;}}return '';};const tbls=getStatTbls();if(tbls.length===0){if(win)win.close();alert('VolleyRate: Bu sayfada istatistik tablosu bulunamadı. Maç istatistik sekmesinin açık olduğundan emin olun.');return;}const tn=namesFromTitle();let homeName=tn[0]||'Ev Sahibi',awayName=tn[1]||'Deplasman',homeText='',awayText='';if(tbls.length>=2){homeText=readTbl(tbls[0]).join('\\n');awayText=readTbl(tbls[1]).join('\\n');if(awayText===homeText)awayText='';}else{const initialText=readTbl(tbls[0]).join('\\n');let hBtn=findByText(tn[0],tbls[0]);let aBtn=findByText(tn[1],tbls[0]);if(!hBtn||!aBtn){const pair=findTeamTabs(tbls[0]);if(pair){hBtn=hBtn||pair[0];aBtn=aBtn||pair[1];homeName=clean(pair[0].innerText||pair[0].textContent)||homeName;awayName=clean(pair[1].innerText||pair[1].textContent)||awayName;}}if(hBtn&&aBtn){clickEl(hBtn);await wait(250);const afterH=getStatTbls()[0]?readTbl(getStatTbls()[0]).join('\\n'):initialText;if(afterH!==initialText){homeText=afterH;awayText=initialText;}else{homeText=initialText;clickEl(aBtn);const second=await waitChange(homeText);if(second)awayText=second;}if(awayText===homeText)awayText='';clickEl(hBtn);}else if(aBtn){homeText=initialText;clickEl(aBtn);const second=await waitChange(homeText);if(second)awayText=second;}else{homeText=initialText;}}const payload={homeName:homeName||'Ev Sahibi',awayName:awayName||'Deplasman',homeText,awayText,title:document.title||'',sourceUrl:location.href.split(/[?#]/)[0]};const enc=btoa(unescape(encodeURIComponent(JSON.stringify(payload))));const url=o+'#import='+enc;if(win){win.location.href=url;}else{window.open(url,'_blank')||alert('Pop-up engellendi! Lütfen bu site için pop-up izni verin.');}}catch(e){if(win)win.close();alert('VolleyRate aktarım hatası: '+(e&&e.message?e.message:e));}})();`;
  return `javascript:${fnBody}`;
}

export function BookmarkletModal({ open, onClose }: BookmarkletModalProps) {
  const [origin, setOrigin] = useState("https://utkugunce.github.io/volleyrate/");
  const [copied, setCopied] = useState(false);
  const linkRef = useRef<HTMLAnchorElement>(null);

  useEffect(() => {
    if (typeof window !== "undefined") {
      const path = window.location.pathname.endsWith("/")
        ? window.location.pathname
        : `${window.location.pathname}/`;
      setOrigin(`${window.location.origin}${path}`);
    }
  }, []);

  const code = useMemo(() => buildBookmarkletCode(origin), [origin]);

  // Set javascript: href directly on the DOM node so React doesn't block/warn
  useEffect(() => {
    if (open && linkRef.current) {
      linkRef.current.setAttribute("href", code);
    }
  }, [open, code]);

  if (!open) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-black/75 backdrop-blur-xs"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-lg rounded-2xl bg-zinc-950 border border-zinc-800 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-500/15 text-emerald-400">
              <Bookmark className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                Tek Tık Yer İmi (403&apos;süz Aktarım)
              </h2>
              <p className="text-[11px] text-zinc-400">
                Açık maç sekmesindeki tabloları doğrudan VolleyRate&apos;e aktarır
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900 transition-colors cursor-pointer"
            aria-label="Kapat"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5">
          {/* Draggable button */}
          <div className="rounded-xl bg-zinc-900/70 border border-zinc-800 p-4 text-center space-y-3">
            <p className="text-xs text-zinc-300">
              Aşağıdaki düğmeyi tarayıcınızın{" "}
              <strong className="text-white">Yer İmleri Çubuğuna</strong>{" "}
              sürükleyip bırakın:
            </p>
            <div className="flex items-center justify-center gap-2.5 flex-wrap">
              <a
                ref={linkRef}
                onClick={(e) => {
                  e.preventDefault();
                }}
                draggable
                title="Bu düğmeyi yer imleri çubuğuna sürükleyin"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-sm font-bold shadow-lg shadow-emerald-500/20 cursor-grab active:cursor-grabbing select-none transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                VolleyRate&apos;e Gönder
              </a>

              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-medium border border-zinc-700 transition-colors cursor-pointer"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-emerald-300">Kopyalandı</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-zinc-400" />
                    Kodu Kopyala
                  </>
                )}
              </button>
            </div>
            <p className="text-[10px] text-zinc-500 font-mono">
              Hedef adres: {origin}
            </p>
          </div>

          {/* Steps */}
          <ol className="space-y-2.5 text-xs text-zinc-300">
            <li className="flex items-start gap-2.5">
              <span className="w-5 h-5 rounded-full bg-zinc-800 border border-zinc-700 text-emerald-400 font-mono text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                1
              </span>
              <span>
                Tarayıcınızda <strong>Yer İmleri Çubuğu</strong> görünmüyorsa{" "}
                <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-200 text-[10px] font-mono">
                  Ctrl + Shift + B
                </kbd>{" "}
                tuşlarıyla açın ve yukarıdaki düğmeyi sürükleyin.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="w-5 h-5 rounded-full bg-zinc-800 border border-zinc-700 text-emerald-400 font-mono text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                2
              </span>
              <span>
                Kendi tarayıcınızda VolleyStation veya CEV/TVF maç sayfasını açın
                ve istatistik tablolarının yüklendiğinden emin olun.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="w-5 h-5 rounded-full bg-zinc-800 border border-zinc-700 text-emerald-400 font-mono text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                3
              </span>
              <span>
                Yer imi çubuğundaki{" "}
                <strong className="text-emerald-300">VolleyRate&apos;e Gönder</strong>{" "}
                düğmesine tıklayın. VolleyStation&apos;daki{" "}
                <strong>iki takım sekmesini de otomatik okuyup</strong> yeni
                sekmede birlikte puanlar.
              </span>
            </li>
          </ol>

          <div className="rounded-lg bg-zinc-900/50 border border-zinc-800/80 px-3 py-2 text-[11px] text-zinc-400 flex items-center gap-2">
            <ExternalLink className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <span>
              CORS/CSP engeline takılmamak için <code>fetch</code> yerine{" "}
              <code>window.open(&apos;/#import=...&apos;)</code> kullanılır;
              tüm veriler tarayıcınızda yerel olarak işlenir.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
