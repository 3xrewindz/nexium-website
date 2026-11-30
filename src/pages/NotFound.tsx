import { Link } from "react-router-dom";

export function NotFound() {
  return (
    <main className="page not-found">
      <div className="not-found-mark">404</div>
      <h1>Off the island.</h1>
      <p>That page does not exist. Head back to the drop bus.</p>
      <Link className="btn btn-primary" to="/">
        Back home
      </Link>
    </main>
  );
}
