import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'PulseGrid — Webhook Reliability Engine & AI Incident Triage',
  description:
    'Fault-tolerant webhook delivery platform with live chaos engineering, circuit breakers, DLQ replay, and Python AI root-cause analysis.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen antialiased selection:bg-cyan-500/30 selection:text-cyan-200">
        {children}
      </body>
    </html>
  );
}
