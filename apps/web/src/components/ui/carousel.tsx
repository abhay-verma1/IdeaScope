'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

export function Carousel({ label, slides }: { label: string; slides: ReactNode[] }) {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(slides.length > 1);

  const update = useCallback(() => {
    const el = track.current;
    if (!el) return;
    const first = el.firstElementChild as HTMLElement | null;
    const step = first ? first.offsetWidth + 16 : el.clientWidth;
    setIndex(Math.round(el.scrollLeft / step));
    setCanPrev(el.scrollLeft > 4);
    setCanNext(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  }, []);

  useEffect(() => {
    update();
    const el = track.current;
    el?.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      el?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [update]);

  const scrollTo = (i: number) => {
    const el = track.current;
    const target = el?.children[Math.max(0, Math.min(slides.length - 1, i))] as
      HTMLElement | undefined;
    if (el && target) el.scrollTo({ left: target.offsetLeft - el.offsetLeft, behavior: 'smooth' });
  };

  return (
    <section aria-roledescription="carousel" aria-label={label} className="relative">
      <div
        ref={track}
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight') {
            e.preventDefault();
            scrollTo(index + 1);
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            scrollTo(index - 1);
          }
        }}
        className="carousel-track flex gap-4 overflow-x-auto pb-2"
      >
        {slides.map((slide, i) => (
          <div
            key={i}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} of ${slides.length}`}
            className="w-[85%] shrink-0 sm:w-[calc((100%-1rem)/2)] lg:w-[calc((100%-2rem)/3)]"
          >
            {slide}
          </div>
        ))}
      </div>

      <div className="mt-4 flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={() => scrollTo(index - 1)}
          disabled={!canPrev}
          aria-label="Previous"
          className="btn-outline size-9 !rounded-full text-sm"
        >
          ←
        </button>
        <div className="flex gap-1.5">
          {slides.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-current={i === index ? 'true' : undefined}
              aria-label={`Slide ${i + 1}`}
              onClick={() => scrollTo(i)}
              className={`h-2 rounded-full transition-all duration-200 ${
                i === index ? 'w-6 bg-primary' : 'w-2 bg-border hover:bg-muted'
              }`}
            />
          ))}
        </div>
        <button
          type="button"
          onClick={() => scrollTo(index + 1)}
          disabled={!canNext}
          aria-label="Next"
          className="btn-outline size-9 !rounded-full text-sm"
        >
          →
        </button>
      </div>
    </section>
  );
}
