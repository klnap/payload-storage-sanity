// biome-ignore lint/style/noDefaultExport: Next.js requires a default export in this file.
export default function Layout({ children }) {
  return (
    <html>
      <body>{children}</body>
    </html>
  )
}
