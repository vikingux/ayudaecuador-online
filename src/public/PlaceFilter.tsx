import { ChevronDown, LocateFixed } from 'lucide-react';
import { Button, Field, FieldError } from './design/ui';
import type { Near } from './PublicApp';

/** Provincia y «Cerca de mí», iguales en Donar y en el mapa. */
export function PlaceFilter({
  near, provinces, province, onProvince, tight, nearby = true,
}: { tight?: boolean; /** Falso cuando lo que se ve no tiene puntos que ordenar por distancia. */ nearby?: boolean; near: Near; provinces: string[]; province: string; onProvince: (p: string) => void }) {
  return (
    <section className={`pub-stack${tight ? ' pub-place--tight' : ''}`} aria-label="Dónde buscar">
      {nearby && <Button
        wide
        variant={tight ? 'quiet' : 'primary'}
        icon={LocateFixed}
        busy={near.busy}
        onClick={() => {
          if (near.busy) return;
          onProvince('');
          near.ask();
        }}
      >
        {near.busy ? 'Buscando…' : 'Cerca de mí'}
      </Button>}
      <div role="alert"><FieldError id="near-error">{near.error}</FieldError></div>
      <Field label={tight ? 'Provincia' : 'O elige tu provincia'}>
        {(props) => (
          <div className="pub-select">
            <select
              {...props}
              className="pub-input"
              value={province}
              onChange={(e) => {
                near.clear();
                onProvince(e.target.value);
              }}
            >
              <option value="">Todo el país</option>
              {provinces.map((p) => <option key={p}>{p}</option>)}
            </select>
            <ChevronDown size={24} aria-hidden="true" />
          </div>
        )}
      </Field>
    </section>
  );
}
