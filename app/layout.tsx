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
  title: 'SONORA — menedżer biblioteki muzycznej',
  description:
    'Osobista biblioteka albumów z Last.fm: oceny, recenzje, kolekcje, ruletka odsłuchów i statystyki słuchania.',
  applicationName: 'SONORA',
  icons: { icon: '/icon.svg' },
}

export const viewport: Viewport = {
  colorScheme: 'dark',
  themeColor: '#0d0c13',
  // The floating navigation island needs the full width, not the safe-area
  // inset the browser applies by default.
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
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
