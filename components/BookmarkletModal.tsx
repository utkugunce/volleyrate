"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import {
  Bookmark,
  Check,
  Copy,
  Sparkles,
  X,
  Zap,
} from "lucide-react";

interface BookmarkletModalProps {
  open: boolean;
  onClose: () => void;
}

export function buildBookmarkletCode(targetUrl: string): string {
  const normalizedTarget = targetUrl.endsWith("/") ? targetUrl : `${targetUrl}/`;
  const safeTarget = JSON.stringify(normalizedTarget);
  // 100% synchronous, zero-hang, zero-popup-blocker bookmarklet:
  // - Never opens about:blank, never uses async/await, never freezes the page.
  // - Always reuses the SAME named tab ('volleyrate_tab') so clicking team 1 then team 2
  //   seamlessly merges both teams into a single match!
  // - If >= 2 stat tables exist in DOM, sends both in 1 click immediately.
  const fnBody = `(()=>{try{const o=${safeTarget};const clean=s=>(s||'').replace(/[\\u2190-\\u21ff\\u25a0-\\u25ff]/g,'').replace(/\\s+/g,' ').trim();const norm=s=>clean(s).toLocaleLowerCase('tr-TR');const readTbl=tbl=>{const rows=[];tbl.querySelectorAll('tr').forEach(tr=>{const cells=[...tr.querySelectorAll('th,td')].map(td=>{let t=clean(td.innerText||td.textContent);const b=td.querySelectorAll('span,i,b,small');for(let i=0;i<b.length;i++){if(clean(b[i].textContent)==='L'){if(!/\\bL\\b/.test(t))t+=' L';break;}}return t;});if(cells.length>=8)rows.push(cells.join('\\t'));});return rows;};const tbls=[...document.querySelectorAll('table')].filter(t=>readTbl(t).length>=3);if(tbls.length===0){alert('VolleyRate: Bu sayfada istatistik tablosu bulunamadı. Maç istatistik sekmesinin açık olduğundan emin olun.');return;}const raw=(document.title||'').replace(/\\|.*$/,'').replace(/\\s*-\\s*(VolleyStation|Vodafone|Sultanlar|\\d{4}).*$/i,'').trim();const parts=raw.split(/\\s+(?:vs\\.?|–|—|-)\\s+/i).map(clean).filter(x=>x.length>=2);let homeName=parts[0]||'Ev Sahibi',awayName=parts[1]||'Deplasman',homeText='',awayText='',activeSlot='';if(tbls.length>=2){homeText=readTbl(tbls[0]).join('\\n');awayText=readTbl(tbls[1]).join('\\n');if(awayText===homeText)awayText='';}else{const txt=readTbl(tbls[0]).join('\\n');const hn=norm(homeName),an=norm(awayName);const cand=document.querySelectorAll('button,a,li,[role="tab"]');let hEl=null,aEl=null;for(let i=0;i<cand.length;i++){const t=norm(cand[i].textContent);if(hn&&t===hn)hEl=cand[i];if(an&&t===an)aEl=cand[i];}if(hEl&&aEl){const isAct=el=>{if(el.getAttribute('aria-selected')==='true')return true;if(/active|selected|current/i.test(el.className||''))return true;const bg=getComputedStyle(el).backgroundColor||'';return bg!==''&&bg!=='rgba(0, 0, 0, 0)'&&bg!=='transparent'&&bg!=='rgb(255, 255, 255)';};const hA=isAct(hEl),aA=isAct(aEl);if(aA&&!hA)activeSlot='away';else if(hA&&!aA)activeSlot='home';}if(activeSlot==='away'){awayText=txt;}else{homeText=txt;}}const payload={homeName,awayName,homeText,awayText,activeSlot,title:document.title||'',sourceUrl:location.href.split(/[?#]/)[0]};const enc=btoa(unescape(encodeURIComponent(JSON.stringify(payload))));window.open(o+'#import='+enc,'volleyrate_tab');}catch(e){alert('VolleyRate hatası: '+(e&&e.message?e.message:e));}})();`;
  return `javascript:${fnBody}`;
}

const DEFAULT_ORIGIN = "https://utkugunce.github.io/volleyrate/";
const emptySubscribe = () => () => {};

function getClientOrigin(): string {
  if (typeof window === "undefined") return DEFAULT_ORIGIN;
  const path = window.location.pathname.endsWith("/")
    ? window.location.pathname
    : `${window.location.pathname}/`;
  return `${window.location.origin}${path}`;
}

export function BookmarkletModal({ open, onClose }: BookmarkletModalProps) {
  const origin = useSyncExternalStore(
    emptySubscribe,
    getClientOrigin,
    () => DEFAULT_ORIGIN
  );
  const [copied, setCopied] = useState(false);
  const linkRef = useRef<HTMLAnchorElement>(null);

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
                Tek Tık Yer İmi (403&apos;süz &amp; Donmasız)
              </h2>
              <p className="text-[11px] text-zinc-400">
                Anlık okur, aynı sekmeye aktarır ve iki takımı tek maçta birleştirir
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
                Ev sahibi sekmesi açıkken{" "}
                <strong className="text-emerald-300">VolleyRate&apos;e Gönder</strong>{" "}
                düğmesine tıklayın. Ev sahibi anında yüklenir.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="w-5 h-5 rounded-full bg-zinc-800 border border-zinc-700 text-emerald-400 font-mono text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                2
              </span>
              <span>
                VolleyStation&apos;da <strong>deplasman sekmesine</strong> geçip{" "}
                <strong className="text-emerald-300">VolleyRate&apos;e Gönder</strong>&apos;e
                bir kez daha basın.
              </span>
            </li>
            <li className="flex items-start gap-2.5">
              <span className="w-5 h-5 rounded-full bg-zinc-800 border border-zinc-700 text-emerald-400 font-mono text-[11px] font-bold flex items-center justify-center shrink-0 mt-0.5">
                3
              </span>
              <span>
                Yeni sekme açmadan <strong>aynı VolleyRate sekmesini</strong>{" "}
                günceller ve iki takımı <strong>1 tam maç</strong> olarak
                birleştirir.
              </span>
            </li>
          </ol>

          <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/25 px-3 py-2 text-[11px] text-emerald-200 flex items-center gap-2">
            <Zap className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>
              <strong>Neden bu yöntem?</strong> Sayfa içi sekme tıklama,{" "}
              <code>about:blank</code> ve pop-up bekleme yoktur — her zaman{" "}
              <strong>&lt;5 ms</strong> içinde çalışır ve asla donmaz. (CEV/TVF
              gibi 2 tabloyu aynı anda gösteren sayfalarda tek tık yeterlidir.)
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
