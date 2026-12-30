import "./style.css";
export const metadata = {
  title: "Aegis | Release evaluation lab",
  description: "Explore the evidence behind a release decision.",
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
