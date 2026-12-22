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
  // Single-line compact bookmarklet reading DOM tables from the open tab
  const fnBody = `(()=>{try{const o=${safeTarget};const clean=s=>(s||'').replace(/\\s+/g,' ').trim();const tbls=[...document.querySelectorAll('table')].filter(t=>{const trs=t.querySelectorAll('tr');return trs.length>=4;});const pick=(tbl,idx)=>{const rows=[];tbl.querySelectorAll('tr').forEach(tr=>{const cells=[...tr.querySelectorAll('th,td')].map(td=>{let txt=clean(td.innerText||td.textContent);const libEl=td.querySelector('[class*="libero"],[class*="badge"],.label,.pos');if(libEl&&clean(libEl.textContent)==='L'&&!/\\bL\\b/.test(txt)){txt+=' L';}return txt;});if(cells.length>=8)rows.push(cells.join('\\t'));});let name='';let p=tbl.previousElementSibling;for(let i=0;i<5&&p;i++){const t=clean(p.innerText||p.textContent);if(t&&t.length>=2&&t.length<=45&&!/set|toplam|total|stats|istatistik/i.test(t)){name=t;break;}p=p.previousElementSibling;}if(!name&&tbl.parentElement){const h=tbl.parentElement.querySelector('h1,h2,h3,h4,[class*="team-name"],[class*="teamName"],.team-name');if(h){const t=clean(h.textContent);if(t&&t.length<=45)name=t;}}return{name:name||(idx===0?'Ev Sahibi':'Deplasman'),text:rows.join('\\n'),count:rows.length};};const parsed=tbls.map((t,i)=>pick(t,i)).filter(x=>x.count>=3);if(parsed.length===0){alert('VolleyRate: Bu sayfada uygun istatistik tablosu bulunamadı. Maç istatistik sekmesinin açık olduğundan emin olun.');return;}const payload={homeName:parsed[0]?.name||'Ev Sahibi',awayName:parsed[1]?.name||'Deplasman',homeText:parsed[0]?.text||'',awayText:parsed[1]?.text||'',title:document.title||'',sourceUrl:location.href};const enc=btoa(unescape(encodeURIComponent(JSON.stringify(payload))));window.open(o+'#import='+enc,'_blank');}catch(e){alert('VolleyRate aktarım hatası: '+(e&&e.message?e.message:e));}})();`;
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
                düğmesine tıklayın. Veriler yeni sekmede otomatik açılıp puanlanır.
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
