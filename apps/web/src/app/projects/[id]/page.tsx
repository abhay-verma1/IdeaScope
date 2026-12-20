import { projectDetailSchema } from '@ideascope/shared';
import type { Metadata } from 'next';
import { notFound, redirect } from 'next/navigation';
import { ProjectReport } from '../../../components/account/project-report';
import { PageBand } from '../../../components/page-band';
import { ErrorCard } from '../../../components/report/states';
import { currentUser } from '../../../lib/auth';
import { apiAsUser } from '../../../lib/server-api';

export const metadata: Metadata = { title: 'Project' };
export const dynamic = 'force-dynamic';

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await currentUser();
  if (!user) redirect(`/login?callbackUrl=/projects/${encodeURIComponent(id)}`);
  if (!/^\d+$/.test(id)) notFound();

  let project;
  try {
    project = await apiAsUser(user.id, `/me/projects/${id}`, projectDetailSchema);
  } catch {
    return (
      <>
        <PageBand />
        <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
          <ErrorCard message="This project couldn't be loaded right now." />
        </div>
      </>
    );
  }
  if (!project) notFound();

  return (
    <>
      <PageBand>
        <div className="mx-auto max-w-6xl px-4 pt-6 pb-10 sm:px-6">
          <p className="text-sm font-medium text-gradient">
            {project.repoFullName ? 'Tracked project' : 'Marked idea'}
          </p>
          <h1 className="text-3xl font-bold tracking-tight text-on-band">{project.title}</h1>
          {project.repoFullName ? (
            <a
              href={`https://github.com/${project.repoFullName}`}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-1 inline-block text-on-band-muted underline-offset-2 hover:underline"
            >
              github.com/{project.repoFullName}
            </a>
          ) : (
            <p className="mt-1 text-on-band-muted">No repo connected yet.</p>
          )}
        </div>
      </PageBand>
      <ProjectReport project={project} />
    </>
  );
}
