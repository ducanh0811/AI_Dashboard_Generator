import type { Metadata } from 'next';
import './globals.css';
import { ThemeProvider } from '../lib/theme-provider';

export const metadata: Metadata = {
  title: 'AI Dashboard Generator',
  description: 'Generate beautiful dashboards from your data using AI',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased font-sans">
        <ThemeProvider>
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
