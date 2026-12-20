import Link from 'next/link';
import { PageBand } from '../components/page-band';
import { Carousel } from '../components/ui/carousel';
import { BENEFITS, EXAMPLE_IDEAS } from '../lib/site';

const STEPS = [
  { title: 'Describe it', body: 'A title, a few sentences, your planned features and stack.' },
  {
    title: 'Get the evidence',
    body: 'Similar projects, a crowding trend, interview value, risk, time and cost.',
  },
  {
    title: 'Mark and track',
    body: 'Save it to your profile, connect your repo, and watch completion grow.',
  },
] as const;

export default function HomePage() {
  return (
    <>
      <PageBand>
        <section className="mx-auto max-w-3xl px-4 pt-14 pb-20 text-center sm:px-6 md:pt-20 md:pb-24">
          <p className="animate-rise mx-auto inline-flex items-center gap-2 rounded-full border border-border bg-surface/70 px-3 py-1 text-xs font-medium text-muted">
            <span className="size-1.5 rounded-full bg-primary" aria-hidden />
            Backed by tens of thousands of GitHub projects
          </p>
          <h1
            className="animate-rise mt-5 text-4xl font-bold tracking-tight text-on-band sm:text-5xl"
            style={{ animationDelay: '40ms' }}
          >
            Know if your project idea <span className="text-gradient">stands out</span> before you
            build it
          </h1>
          <p
            className="animate-rise mx-auto mt-5 max-w-2xl text-lg text-on-band-muted"
            style={{ animationDelay: '80ms' }}
          >
            Describe your idea and get a uniqueness score, a crowding trend, and an honest read on
            interview value, risk and cost. Every result is backed by similar GitHub repos, so you
            skip hours of manual research.
          </p>
          <div
            className="animate-rise mt-8 flex flex-wrap justify-center gap-3"
            style={{ animationDelay: '120ms' }}
          >
            <Link href="/analyze" className="btn-gradient px-7 py-3">
              Start <span aria-hidden>→</span>
            </Link>
            <Link href="#examples" className="btn-outline px-6 py-3">
              Try an example
            </Link>
          </div>
        </section>
      </PageBand>

      <section aria-labelledby="how-heading" className="mx-auto max-w-6xl px-4 sm:px-6">
        <h2 id="how-heading" className="sr-only">
          How it works
        </h2>
        <ol className="grid gap-4 sm:grid-cols-3">
          {STEPS.map((step, i) => (
            <li
              key={step.title}
              className="animate-rise card-lift flex gap-4 rounded-xl border border-border bg-surface p-5"
              style={{ animationDelay: `${120 + i * 40}ms` }}
            >
              <span className="btn-gradient size-9 shrink-0 !rounded-full text-sm" aria-hidden>
                {i + 1}
              </span>
              <div>
                <h3 className="font-semibold">{step.title}</h3>
                <p className="mt-1 text-sm text-muted">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section
        id="examples"
        className="mx-auto mt-16 max-w-6xl scroll-mt-[calc(var(--header-h,0px)+2rem)] px-4 sm:px-6"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">Try an example</h2>
            <p className="mt-1 text-muted">Pick one to open the analyzer with it filled in.</p>
          </div>
        </div>
        <div className="mt-6">
          <Carousel
            label="Example ideas"
            slides={EXAMPLE_IDEAS.map((example) => (
              <Link
                key={example.id}
                href={`/analyze?example=${example.id}`}
                className="card-lift hover-gradient-border group flex h-full flex-col rounded-xl border border-border bg-surface p-5"
              >
                <span className="text-xs font-semibold tracking-wide text-gradient uppercase">
                  Example
                </span>
                <h3 className="mt-1 text-lg font-semibold">{example.title}</h3>
                <p className="mt-1 text-sm text-muted">{example.tagline}</p>
                <p className="mt-3 flex flex-wrap gap-1.5">
                  {example.techStack.map((t) => (
                    <span
                      key={t}
                      className="rounded-full bg-surface-muted px-2 py-0.5 text-xs text-muted"
                    >
                      {t}
                    </span>
                  ))}
                </p>
                <span className="mt-auto pt-4 text-sm font-medium text-primary">
                  Analyze this{' '}
                  <span
                    aria-hidden
                    className="inline-block transition-transform duration-150 group-hover:translate-x-1"
                  >
                    →
                  </span>
                </span>
              </Link>
            ))}
          />
        </div>
      </section>

      <section
        id="benefits"
        className="mx-auto mt-16 max-w-6xl scroll-mt-[calc(var(--header-h,0px)+2rem)] px-4 sm:px-6"
      >
        <h2 className="text-center text-2xl font-semibold tracking-tight sm:text-3xl">
          Why use it
        </h2>
        <p className="mx-auto mt-2 max-w-2xl text-center text-muted">
          Scores come from measurable signals, not an AI&apos;s opinion.
        </p>
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {BENEFITS.map((benefit, i) => (
            <article
              key={benefit.title}
              className="animate-rise card-lift rounded-xl border border-border bg-surface p-6"
              style={{ animationDelay: `${Math.min(i, 5) * 30}ms` }}
            >
              <span
                className="mb-3 block h-1 w-10 rounded-full"
                style={{
                  backgroundImage: 'linear-gradient(90deg,var(--grad-from),var(--grad-to))',
                }}
                aria-hidden
              />
              <h3 className="font-semibold">{benefit.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{benefit.body}</p>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
