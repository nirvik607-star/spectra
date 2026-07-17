import { Link, Route, Routes } from "react-router-dom";
import { SpectraLab } from "./components/SpectraLab";
import { SpectraDemo } from "./demos/SpectraDemo";

function DemoPage() {
  return (
    <main className="spectra-page">
      <header className="spectra-page__header">
        <div>
          <span>Audio / WebGL2</span>
          <h1>Spectra</h1>
        </div>
        <Link to="/lab">Open creator lab →</Link>
      </header>
      <section className="spectra-page__stage" aria-label="Spectra visualizer">
        <SpectraDemo />
      </section>
      <p className="spectra-page__note">
        Press play for a locally generated demo loop, upload your own audio, or
        share computer audio. No demo media files are bundled.
      </p>
    </main>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<DemoPage />} />
      <Route path="/lab" element={<SpectraLab />} />
      <Route path="*" element={<DemoPage />} />
    </Routes>
  );
}
