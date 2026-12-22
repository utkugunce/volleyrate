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
  // Fast, non-blocking bookmarklet:
  // 1. Opens target tab synchronously (avoids Opera/Chrome popup blockers).
  // 2. Reads current table immediately (zero layout thrashing).
  // 3. Clicks the away team tab found by exact title match, waits at most 1.5s.
  // 4. ALWAYS navigates the opened tab in finally{} so it never gets stuck on about:blank!
  const fnBody = `(async()=>{const o=${safeTarget};const clean=s=>(s||'').replace(/[\\u2190-\\u21ff\\u25a0-\\u25ff]/g,'').replace(/\\s+/g,' ').trim();const norm=s=>clean(s).toLocaleLowerCase('tr-TR');const wait=ms=>new Promise(r=>setTimeout(r,ms));const readTbl=(tbl)=>{const rows=[];if(!tbl)return rows;tbl.querySelectorAll('tr').forEach(tr=>{const cells=[...tr.querySelectorAll('th,td')].map(td=>{let txt=clean(td.innerText||td.textContent);const badges=td.querySelectorAll('span,i,b,small');for(let i=0;i<badges.length;i++){if(clean(badges[i].textContent)==='L'){if(!/\\bL\\b/.test(txt))txt+=' L';break;}}return txt;});if(cells.length>=8)rows.push(cells.join('\\t'));});return rows;};const getStatTbls=()=>[...document.querySelectorAll('table')].filter(t=>readTbl(t).length>=3);const namesFromTitle=()=>{const raw=(document.title||'').replace(/\\|.*$/,'').replace(/\\s*-\\s*(VolleyStation|Vodafone|Sultanlar|\\d{4}).*$/i,'').trim();const m=raw.split(/\\s+(?:vs\\.?|–|—|-)\\s+/i).map(clean).filter(x=>x.length>=2);return m.length>=2?[m[0],m[1]]:['',''];};const findTab=(name)=>{if(!name)return null;const target=norm(name);const els=document.querySelectorAll('button,a,li,[role="tab"]');for(let i=els.length-1;i>=0;i--){const el=els[i];if(norm(el.textContent)===target)return el;}return null;};const tbls=getStatTbls();if(tbls.length===0){alert('VolleyRate: Bu sayfada istatistik tablosu bulunamadı.');return;}const win=window.open('about:blank','_blank');if(win){try{win.document.title='VolleyRate';win.document.body.innerHTML='<p style="font-family:sans-serif;background:#09090b;color:#f4f4f5;padding:32px;margin:0;height:100vh">VolleyRate: Veriler aktarılıyor...</p>';}catch(_){}}const tn=namesFromTitle();let homeName=tn[0]||'Ev Sahibi',awayName=tn[1]||'Deplasman',homeText='',awayText='';try{if(tbls.length>=2){homeText=readTbl(tbls[0]).join('\\n');awayText=readTbl(tbls[1]).join('\\n');if(awayText===homeText)awayText='';}else{homeText=readTbl(tbls[0]).join('\\n');const aBtn=findTab(tn[1]);const hBtn=findTab(tn[0]);if(aBtn){try{aBtn.click();}catch(_){}for(let i=0;i<8;i++){await wait(180);const cur=getStatTbls();if(cur[0]){const txt=readTbl(cur[0]).join('\\n');if(txt&&txt!==homeText){awayText=txt;break;}}}if(hBtn){try{hBtn.click();}catch(_){}}}}}catch(_){}const payload={homeName,awayName,homeText,awayText,title:document.title||'',sourceUrl:location.href.split(/[?#]/)[0]};const enc=btoa(unescape(encodeURIComponent(JSON.stringify(payload))));const url=o+'#import='+enc;if(win){win.location.href=url;}else{window.open(url,'_blank');}})();`;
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
