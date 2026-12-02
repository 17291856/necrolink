import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: 'Necrolink — The Dead-Link Necromancer',
  description:
    'Summon dead URLs from the Internet Archive, resurrect clean readable pages, and run an autopsy on every outbound link.',
};

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} dark h-full antialiased`}
    >
      <body className="necrolink-bg min-h-full flex flex-col bg-zinc-950 text-zinc-100 font-sans overflow-x-hidden">
        {children}
      </body>
    </html>
  );
}
