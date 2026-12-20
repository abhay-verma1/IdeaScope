import { SkeletonCard } from './loaders';
import { PageBand } from './page-band';

export function PlaceholderPage({ title, note }: { title: string; note: string }) {
  return (
    <>
      <PageBand>
        <div className="mx-auto max-w-6xl px-4 pt-10 pb-20 sm:px-6">
          <h1 className="text-3xl font-bold tracking-tight text-on-band">{title}</h1>
          <p className="mt-2 text-on-band-muted">{note}</p>
        </div>
      </PageBand>
      <div className="mx-auto grid max-w-6xl gap-5 px-4 sm:grid-cols-2 sm:px-6">
        <SkeletonCard />
        <SkeletonCard />
      </div>
    </>
  );
}
