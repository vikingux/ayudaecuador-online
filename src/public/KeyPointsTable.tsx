import type { KeyPoint } from './keyPoints';

/** Lo que hay que saber en cinco renglones, debajo del mapa. El detalle va después. */
export function KeyPoints({ points }: { points: KeyPoint[] }) {
  return (
    <table className="pub-key" aria-label="Puntos clave">
      <tbody>
        {points.map(([label, value, mark]) => <tr key={label}><th scope="row" className={mark && `pub-key--${mark}`}>{label}</th><td>{value}</td></tr>)}
      </tbody>
    </table>
  );
}
