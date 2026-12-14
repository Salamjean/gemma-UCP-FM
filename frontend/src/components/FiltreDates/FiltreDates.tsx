import { FaCalendarAlt, FaTimes } from 'react-icons/fa';
import s from './FiltreDates.module.css';

const p2 = (n: number) => String(n).padStart(2, '0');

/** Extrait la date ISO « AAAA-MM-JJ » d'une chaîne ISO ou Date */
export function jourIso(val: string | null | undefined): string | null {
  if (!val) return null;
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(val);
  if (m) return m[1];
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
}

/** Vérifie si une date se situe dans la période [dateDebut, dateFin] */
export function dansPeriode(val: string | null | undefined, dateDebut: string, dateFin: string): boolean {
  if (!dateDebut && !dateFin) return true;
  const j = jourIso(val);
  if (!j) return false;
  if (dateDebut && j < dateDebut) return false;
  if (dateFin && j > dateFin) return false;
  return true;
}

const fr = (iso: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};

/** Libellé lisible de la période pour le titre Excel */
export function libellePeriode(dateDebut: string, dateFin: string): string | null {
  if (dateDebut && dateFin) {
    return dateDebut === dateFin ? `le ${fr(dateDebut)}` : `du ${fr(dateDebut)} au ${fr(dateFin)}`;
  }
  if (dateDebut) return `à partir du ${fr(dateDebut)}`;
  if (dateFin) return `jusqu’au ${fr(dateFin)}`;
  return null;
}

/** Suffixe de nom de fichier pour la période */
export function suffixeFichierPeriode(dateDebut: string, dateFin: string): string {
  if (dateDebut && dateFin) return dateDebut === dateFin ? `_${dateDebut}` : `_${dateDebut}_au_${dateFin}`;
  if (dateDebut) return `_depuis_${dateDebut}`;
  if (dateFin) return `_jusquau_${dateFin}`;
  return '';
}

interface Props {
  dateDebut: string;
  dateFin: string;
  onChangeDebut: (v: string) => void;
  onChangeFin: (v: string) => void;
}

/** Filtre par période (Du / Au) avec réinitialisation rapide */
export default function FiltreDates({ dateDebut, dateFin, onChangeDebut, onChangeFin }: Props) {
  const actif = !!(dateDebut || dateFin);
  return (
    <div className={s.groupe} role="group" aria-label="Filtrer par date">
      <label className={s.champDate}>
        <FaCalendarAlt aria-hidden="true" />
        <span>Du</span>
        <input
          type="date"
          value={dateDebut}
          max={dateFin || undefined}
          onChange={(e) => onChangeDebut(e.target.value)}
          aria-label="Date de début"
        />
      </label>
      <label className={s.champDate}>
        <FaCalendarAlt aria-hidden="true" />
        <span>Au</span>
        <input
          type="date"
          value={dateFin}
          min={dateDebut || undefined}
          onChange={(e) => onChangeFin(e.target.value)}
          aria-label="Date de fin"
        />
      </label>
      {actif && (
        <button
          type="button"
          className={s.effacer}
          onClick={() => {
            onChangeDebut('');
            onChangeFin('');
          }}
          title="Réinitialiser les dates"
        >
          <FaTimes aria-hidden="true" /> Effacer
        </button>
      )}
    </div>
  );
}
