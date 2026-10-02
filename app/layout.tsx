import type { Metadata, Viewport } from 'next'
import { Geist, Geist_Mono } from 'next/font/google'
import { Analytics } from '@vercel/analytics/next'

import './globals.css'

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
  display: 'swap',
})

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
  display: 'swap',
})

export const metadata: Metadata = {
  title: 'Scrobble — panel odsłuchów Last.fm',
  description:
    'Podepnij konto Last.fm, przeglądaj swoją historię odsłuchów i zapisuj nowe utwory prosto z przeglądarki.',
  applicationName: 'Scrobble',
}

export const viewport: Viewport = {
  colorScheme: 'dark',
  themeColor: '#14121d',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="pl" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body
        className="antialiased"
        style={
          {
            '--font-display': 'var(--font-geist-sans)',
            '--font-mono': 'var(--font-geist-mono)',
          } as React.CSSProperties
        }
      >
        {children}
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}