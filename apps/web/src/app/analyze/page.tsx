import type { Metadata } from 'next';
import { AnalyzeClient } from '../../components/report/analyze-client';

export const metadata: Metadata = { title: 'Analyze' };

export default function AnalyzePage() {
  return <AnalyzeClient />;
}
