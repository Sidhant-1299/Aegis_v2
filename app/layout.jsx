import "./style.css";
export const metadata = {
  title: "Aegis | Testing AI release advice",
  description:
    "Checks an AI analyst's release advice against a fixed policy and the release evidence.",
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
