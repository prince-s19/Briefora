import type React from 'react';
import { useEffect, useId, useRef, useState } from 'react';
import { animate, mix, motionValue, stagger, transform } from 'framer-motion';
import './thermal-dial.css';

/**
 * Thermal Dial — exact pinui.xyz design, motion physics, travelling tick wave,
 * comet head, rolling digit slots, and letter-by-letter blurred level swap.
 *
 * Adapted to display live project confidence rate (0–100%):
 * - < 35%  -> Low Confidence    (Winter cool blue glow)
 * - 35–69% -> Medium Confidence (Spring warm amber glow)
 * - >= 70% -> High Confidence   (Summer radiant orange-red glow)
 */

export type ThermalDialProps = {
  /** Live confidence score percentage (0–100). */
  value: number;
  min?: number;
  max?: number;
  /** How wide the card is drawn, in px; capped cleanly on narrow screens. */
  size?: number;
  /** Optional override; otherwise follows live <html data-theme / data-color-scheme>. */
  theme?: 'light' | 'dark';
  /** Caption rendered below the dial card. */
  sublabel?: string;
};

const N = 96;
const A0 = -115;
const A1 = 115;
const CX = 220;
const CY = 322;
const R = 166;
const NEEDLE_TOP = CY - R - 16;
const NEEDLE_LEN = 100;
const SVGNS = 'http://www.w3.org/2000/svg';

const levelFor = (v: number): string => (v < 35 ? 'Low' : v < 70 ? 'Medium' : 'High');

/* Exact pinui heat palette: cold blue -> cyan -> amber -> summer red */
const stops = [0, 28, 52, 76, 100];
const c1 = transform(stops, ['#1d4ed8', '#0e7490', '#c2410c', '#e01e0b', '#b3071f']);
const c2 = transform(stops, ['#3b82f6', '#22d3ee', '#f59e0b', '#ff6410', '#ff3d1a']);
const c3 = transform(stops, ['#bfdbfe', '#a5f3fc', '#fde68a', '#ffc24a', '#ffb347']);

function detectDocumentTheme(): 'light' | 'dark' {
  if (typeof document === 'undefined') return 'light';
  const el = document.documentElement;
  const attr = el.getAttribute('data-theme') ?? el.getAttribute('data-color-scheme');
  if (attr === 'dark') return 'dark';
  if (attr === 'light') return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function ThermalDial({
  value,
  min = 0,
  max = 100,
  size = 248,
  theme: themeOverride,
  sublabel,
}: ThermalDialProps) {
  const gradId = useId();
  const [liveTheme, setLiveTheme] = useState<'light' | 'dark'>(
    () => themeOverride ?? detectDocumentTheme(),
  );
  const resolvedTheme = themeOverride ?? liveTheme;

  useEffect(() => {
    if (themeOverride) return;
    const sync = () => {
      setLiveTheme(detectDocumentTheme());
    };
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme', 'data-color-scheme', 'class'],
    });
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', sync);
    return () => {
      obs.disconnect();
      mq.removeEventListener('change', sync);
    };
  }, [themeOverride]);

  const rootRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const ticksRef = useRef<SVGGElement>(null);
  const needleRef = useRef<SVGGElement>(null);
  const washRef = useRef<HTMLDivElement>(null);
  const bloomRef = useRef<HTMLDivElement>(null);
  const haloRef = useRef<HTMLDivElement>(null);
  const seasonRef = useRef<HTMLHeadingElement>(null);
  const leadRef = useRef<HTMLSpanElement>(null);
  const mainRef = useRef<HTMLSpanElement>(null);
  const hintRef = useRef<HTMLParagraphElement>(null);

  const targetRef = useRef(Math.min(max, Math.max(min, Math.round(value))));
  const clampedValue = Math.min(max, Math.max(min, Math.round(value)));
  useEffect(() => {
    targetRef.current = clampedValue;
  }, [clampedValue]);

  const glowK = useRef(resolvedTheme === 'light' ? 0.55 : 1);
  useEffect(() => {
    glowK.current = resolvedTheme === 'light' ? 0.55 : 1;
  }, [resolvedTheme]);

  useEffect(() => {
    const root = rootRef.current;
    const card = cardRef.current;
    const ticksG = ticksRef.current;
    const needle = needleRef.current;
    const wash = washRef.current;
    const bloom = bloomRef.current;
    const halo = haloRef.current;
    const seasonEl = seasonRef.current;
    const leadDigit = leadRef.current;
    const mainDigit = mainRef.current;
    const hintEl = hintRef.current;
    if (
      !root ||
      !card ||
      !ticksG ||
      !needle ||
      !wash ||
      !bloom ||
      !halo ||
      !seasonEl ||
      !leadDigit ||
      !mainDigit
    ) {
      return;
    }

    const rootEl = root;
    const cardEl = card;
    const ticksEl = ticksG;
    const needleEl = needle;
    const washEl = wash;
    const bloomEl = bloom;
    const haloEl = halo;
    const headingEl = seasonEl;
    const leadEl = leadDigit;
    const mainEl = mainDigit;

    const MIN = min;
    const MAX = max;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let alive = true;
    const cleanups: Array<() => void> = [];

    const clamp = (v: number, a = MIN, b = MAX) => Math.min(b, Math.max(a, v));
    const toAngle = (v: number) => A0 + ((v - MIN) / (MAX - MIN)) * (A1 - A0);

    ticksEl.replaceChildren();
    const ticks: Array<{ el: SVGLineElement; tf: number; edge: number; len: number; op: string }> =
      [];
    for (let i = 0; i < N; i += 1) {
      const tf = i / (N - 1);
      const a = A0 + tf * (A1 - A0);
      const line = document.createElementNS(SVGNS, 'line');
      line.setAttribute('x1', String(CX));
      line.setAttribute('x2', String(CX));
      line.setAttribute('y1', String(CY - R));
      line.setAttribute('stroke-width', '1.2');
      line.setAttribute('transform', `rotate(${a.toFixed(2)} ${String(CX)} ${String(CY)})`);
      ticksEl.appendChild(line);
      const edge = 1 - Math.pow(Math.abs(a) / 120, 4);
      ticks.push({ el: line, tf, edge, len: -1, op: '' });
    }

    let shownInt: number | null = null;
    function roll(el: HTMLElement, ch: string, dir: number) {
      if (el.textContent === ch) return;
      el.textContent = ch;
      if (reduce || !dir) {
        el.style.filter = 'none';
        return;
      }
      animate(el, { y: [dir * 18, 0] }, { type: 'spring', stiffness: 620, damping: 36 });
      animate(
        el,
        { opacity: [0.55, 1], filter: ['blur(1.5px)', 'blur(0px)'] },
        {
          duration: 0.14,
          ease: 'easeOut',
          onComplete: () => {
            if (alive) el.style.filter = 'none';
          },
        },
      );
    }

    function setDigits(n: number, dir: number) {
      const s = String(Math.abs(n));
      const lead = (n < 0 ? '−' : '') + s.slice(0, -1);
      roll(leadEl, lead, dir);
      roll(mainEl, s[s.length - 1] ?? '0', dir);
      cardEl.dataset.triple = s.length >= 3 ? 'true' : 'false';
    }

    let seasonName: string | null = null;
    let seasonTimer: ReturnType<typeof setTimeout> | undefined;
    const OUT_MS = 110;
    function makeLetters(word: string) {
      headingEl.replaceChildren(
        ...Array.from(word, (ch) =>
          Object.assign(document.createElement('span'), { textContent: ch }),
        ),
      );
      return headingEl.querySelectorAll('span');
    }
    function lettersIn(word: string) {
      const fresh = makeLetters(word);
      if (reduce) {
        fresh.forEach((s) => {
          s.style.filter = 'none';
        });
        return;
      }
      animate(
        fresh,
        { y: [10, 0], scale: [0.94, 1] },
        { type: 'spring', stiffness: 460, damping: 28, delay: stagger(0.02) },
      );
      animate(
        fresh,
        { opacity: [0, 1], filter: ['blur(2px)', 'blur(0px)'] },
        {
          duration: 0.18,
          delay: stagger(0.02),
          ease: 'easeOut',
          onComplete: () => {
            if (alive) {
              fresh.forEach((s) => {
                s.style.filter = 'none';
              });
            }
          },
        },
      );
    }
    function setSeason(name: string) {
      if (name === seasonName) return;
      const first = seasonName === null;
      seasonName = name;
      clearTimeout(seasonTimer);
      if (first || reduce) {
        lettersIn(name);
        return;
      }
      const old = headingEl.querySelectorAll('span');
      animate(
        old,
        { y: -8, opacity: 0, filter: 'blur(2px)' },
        { duration: OUT_MS / 1000, delay: stagger(0.012), ease: 'easeIn' },
      );
      seasonTimer = setTimeout(
        () => {
          if (alive && seasonName === name) lettersIn(name);
        },
        OUT_MS + old.length * 12,
      );
    }
    cleanups.push(() => {
      clearTimeout(seasonTimer);
    });

    let cur = reduce ? targetRef.current : MIN;
    let vel = 0;
    let wave = 0;
    let lastColorAt: number | null = null;
    const glowIn = motionValue(reduce ? 1 : 0);
    let introDone = reduce;

    function render() {
      const f = clamp((cur - MIN) / (MAX - MIN), 0, 1);

      if (lastColorAt === null || Math.abs(cur - lastColorAt) > 0.05) {
        rootEl.style.setProperty('--pdial-c1', c1(cur));
        rootEl.style.setProperty('--pdial-c2', c2(cur));
        rootEl.style.setProperty('--pdial-c3', c3(cur));
        lastColorAt = cur;
      }

      const amp = reduce ? 0 : 0.8 + f * 1.6;
      for (let i = 0; i < N; i += 1) {
        const tk = ticks[i];
        if (!tk) continue;
        const on = tk.tf <= f + 0.001;
        const behind = f - tk.tf;
        const comet = on && behind < 0.12 ? (1 - behind / 0.12) * 7 : 0;
        const undulate = on ? Math.sin(wave + i * 0.5) * amp : 0;
        const len = (on ? 12 : 9) + comet + undulate;
        const op = ((on ? 0.42 + (1 - clamp(behind * 2.2, 0, 1)) * 0.58 : 0.26) * tk.edge).toFixed(
          3,
        );
        if (Math.abs(len - tk.len) > 0.04) {
          tk.el.setAttribute('y2', (CY - R - len).toFixed(2));
          tk.len = len;
        }
        if (op !== tk.op) {
          tk.el.setAttribute('stroke-opacity', op);
          tk.op = op;
        }
      }

      needleEl.setAttribute(
        'transform',
        `rotate(${toAngle(cur).toFixed(2)} ${String(CX)} ${String(CY)})`,
      );

      const breathe = reduce ? 1 : 1 + Math.sin(wave * 0.5) * 0.015;
      washEl.style.transform = `scaleY(${(mix(0.62, 1.05, f) * breathe).toFixed(4)})`;
      const g = glowIn.get() * glowK.current;
      bloomEl.style.opacity = (g * mix(0.4, 0.95, f) * breathe).toFixed(3);
      haloEl.style.opacity = (g * mix(0.2, 0.6, f)).toFixed(3);

      const r = Math.round(cur);
      if (r !== shownInt) {
        const dir = shownInt === null ? 0 : Math.sign(r - shownInt);
        shownInt = r;
        setDigits(r, dir);
        const name = levelFor(r);
        setSeason(name);
        cardEl.setAttribute('aria-valuenow', String(r));
        cardEl.setAttribute('aria-valuetext', `${String(r)}% confidence (${name})`);
      }
    }

    let raf = 0;
    let last = performance.now();
    function tick(now: number) {
      let frames = Math.min(60, (now - last) / 16.67);
      last = now;
      wave += frames * 0.055;
      const desired = introDone ? targetRef.current : MIN;
      if (reduce) {
        cur = desired;
      } else {
        const k = 0.16;
        const d = 0.76;
        while (frames > 0) {
          const dt = Math.min(1, frames);
          frames -= dt;
          vel += (desired - cur) * k * dt;
          vel *= Math.pow(d, dt);
          cur += vel * dt;
        }
        if (Math.abs(desired - cur) < 0.02 && Math.abs(vel) < 0.02) {
          cur = desired;
          vel = 0;
        }
      }
      render();
      raf = requestAnimationFrame(tick);
    }
    cleanups.push(() => {
      cancelAnimationFrame(raf);
    });

    let introTimer: ReturnType<typeof setTimeout> | undefined;
    // Render immediately so the card is never empty during the brief font check.
    render();
    function intro() {
      if (!alive) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
      if (reduce) {
        cardEl.style.opacity = '1';
        cardEl.style.filter = 'none';
        if (hintEl) hintEl.style.opacity = '1';
        return;
      }
      animate(
        cardEl,
        { scale: [0.96, 1], y: [12, 0] },
        { type: 'spring', stiffness: 280, damping: 24 },
      );
      animate(
        cardEl,
        { opacity: [0.25, 1], filter: ['blur(3px)', 'blur(0px)'] },
        {
          duration: 0.22,
          ease: 'easeOut',
          onComplete: () => {
            if (alive) cardEl.style.filter = 'none';
          },
        },
      );
      animate(
        ticks.map((t) => t.el),
        { opacity: [0, 1] },
        { duration: 0.18, delay: stagger(0.003, { startDelay: 0.04, from: 'center' }) },
      );
      animate(needleEl, { opacity: [0, 1] }, { duration: 0.22, delay: 0.1 });
      animate(glowIn, 1, { duration: 0.65, delay: 0.06, ease: 'easeOut' });
      if (hintEl) {
        animate(
          hintEl,
          { opacity: [0, 1], y: [4, 0] },
          { duration: 0.28, delay: 0.18, ease: 'easeOut' },
        );
      }
      introTimer = setTimeout(() => {
        if (alive) introDone = true;
      }, 90);
    }
    cleanups.push(() => {
      clearTimeout(introTimer);
    });
    void Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 120))]).then(intro);

    return () => {
      alive = false;
      cleanups.forEach((fn) => {
        fn();
      });
    };
  }, [min, max]);

  return (
    <div
      ref={rootRef}
      className="pdial"
      data-theme={resolvedTheme}
      style={{ '--pdial-w': `min(${String(size)}px, 78vw)` } as React.CSSProperties}
    >
      <div className="pdial__wrap">
        <div ref={haloRef} className="pdial__halo" aria-hidden="true" />
        <div ref={bloomRef} className="pdial__bloom" aria-hidden="true" />

        <div
          ref={cardRef}
          className="pdial__card"
          role="meter"
          aria-label="Project confidence score"
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={clampedValue}
          aria-valuetext={`${String(clampedValue)}% confidence (${levelFor(clampedValue)})`}
        >
          <div className="pdial__clip">
            <div ref={washRef} className="pdial__wash" />
            <div className="pdial__walls" />
          </div>
          <div className="pdial__rim" />

          <svg className="pdial__dial" viewBox="0 0 440 458" aria-hidden="true">
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" style={{ stopColor: 'var(--pdial-ink)' }} stopOpacity="1" />
                <stop offset="1" style={{ stopColor: 'var(--pdial-ink)' }} stopOpacity="0.12" />
              </linearGradient>
            </defs>
            <g ref={ticksRef} className="pdial__ticks" strokeLinecap="round" />
            <g ref={needleRef} className="pdial__needle">
              <rect
                x={CX - 0.9}
                y={NEEDLE_TOP}
                width="1.8"
                height={NEEDLE_LEN}
                rx=".9"
                fill={`url(#${gradId})`}
              />
            </g>
          </svg>

          <h3 ref={seasonRef} className="pdial__season" aria-hidden="true" />

          <div className="pdial__value" aria-hidden="true">
            <div className="pdial__num">
              <span className="pdial__slot pdial__lead">
                <span ref={leadRef} />
              </span>
              <span className="pdial__slot pdial__main">
                <span ref={mainRef} />
                <i className="pdial__percent">%</i>
              </span>
            </div>
          </div>
        </div>
      </div>

      {sublabel ? (
        <p ref={hintRef} className="pdial__hint">
          {sublabel}
        </p>
      ) : null}
    </div>
  );
}

export default ThermalDial;
