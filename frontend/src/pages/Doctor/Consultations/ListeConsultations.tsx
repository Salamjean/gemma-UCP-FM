import { motion } from 'framer-motion';
import { useEffect, useMemo, useState } from 'react';
import type { IconType } from 'react-icons';
import { FaClock, FaEye, FaFolderOpen, FaPhoneAlt, FaPlay, FaSearch, FaStethoscope } from 'react-icons/fa';
import { lancerAppelVideo } from '../../../components/AppelVideo';
import { Link } from 'react-router-dom';
import { alerte, messageErreur } from '../../../services/alertes';
import { uploadUrl } from '../../../services/api';
import c from '../../../styles/espace.module.css';
import type { DoctorConsultationItem } from '../../../types';
import { age, initiales } from '../../Infirmier/GestionPatients/DossierMedical/outils';
import s from './Consultations.module.css';
import ExportExcel, { type ColonneExport } from '../../../components/ExportExcel';
import FiltreDates, { dansPeriode, libellePeriode, suffixeFichierPeriode } from '../../../components/FiltreDates';
import { PaginationTableau, usePagination } from '../../../components/Pagination';

const p2 = (n: number) => String(n).padStart(2, '0');
/** Heure telle qu'enregistrée (UTC, comme Laravel) */
export const heure = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
};
export const jour = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : `${p2(d.getUTCDate())}/${p2(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
};

/** Avatar patient (photo ou initiales) */
export function AvatarPatient({ patient }: { patient: DoctorConsultationItem['patient'] }) {
  const [erreur, setErreur] = useState(false);
  const url = patient.imgUrl ? (patient.imgUrl.startsWith('http') ? patient.imgUrl : uploadUrl('patient', patient.imgUrl)) : null;
  const feminin = (patient.genre ?? '').toLowerCase().startsWith('f');
  return url && !erreur ? (
    <img src={url} alt="" className={s.avatar} onError={() => setErreur(true)} />
  ) : (
    <span className={`${s.avatar} ${s.initiales} ${feminin ? s.feminin : ''}`}>{initiales(patient.nom)}</span>
  );
}

interface Props {
  surtitre: string;
  titre: string;
  description: string;
  charger: () => Promise<DoctorConsultationItem[]>;
  /** historique : affiche date complète, issue et documents */
  historique?: boolean;
  /** actualisation automatique (file d'attente) */
  actualiser?: boolean;
  videTitre: string;
  videTexte: string;
  icone?: IconType;
}

/**
 * MÉDECIN > CONSULTATIONS : liste commune (Nouvelles, Tous les patients, Historique)
 * Tableau centré, sans colonne N°, recherche instantanée.
 */
export default function ListeConsultations({ surtitre, titre, description, charger, historique, actualiser, videTitre, videTexte, icone: Icone = FaStethoscope }: Props) {
  const [liste, setListe] = useState<DoctorConsultationItem[] | null>(null);
  const [recherche, setRecherche] = useState('');
  const [dateDebut, setDateDebut] = useState('');
  const [dateFin, setDateFin] = useState('');

  useEffect(() => {
    let actif = true;
    const lire = () =>
      charger()
        .then((l) => actif && setListe(l))
        .catch((e) => {
          if (!actif) return;
          setListe((prev) => prev ?? []);
          alerte.echec(`Impossible de charger les consultations : ${messageErreur(e)}`);
        });
    lire();
    const minuterie = actualiser ? setInterval(lire, 15000) : undefined;
    return () => {
      actif = false;
      if (minuterie) clearInterval(minuterie);
    };
  }, [charger, actualiser]);

  const filtrees = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return (liste ?? []).filter((x) => {
      if (historique && !dansPeriode(x.creeLe || x.date, dateDebut, dateFin)) return false;
      if (!q) return true;
      return [x.patient.nom, x.patient.code, x.code, x.motif, x.prestation].some((v) => v.toLowerCase().includes(q));
    });
  }, [liste, recherche, historique, dateDebut, dateFin]);
  const pg = usePagination(filtrees);
  const periode = historique ? libellePeriode(dateDebut, dateFin) : null;
  const colonnesExport: ColonneExport<DoctorConsultationItem>[] = [
    { titre: 'Date', valeur: (x) => jour(x.creeLe) },
    { titre: 'Heure', valeur: (x) => heure(x.creeLe) },
    { titre: 'Code consultation', valeur: (x) => x.code },
    { titre: 'Code patient', valeur: (x) => x.patient.code },
    { titre: 'Patient', valeur: (x) => x.patient.nom },
    { titre: 'Prestation', valeur: (x) => x.prestation },
    { titre: 'Motif', valeur: (x) => x.motif },
    { titre: 'Issue / Statut', valeur: (x) => (x.terminee ? (x.issue ?? 'Terminée') : 'Non terminée') },
    { titre: 'Urgence', valeur: (x) => (x.urgence ? 'Oui' : 'Non') },
    { titre: 'Ordonnance', valeur: (x) => (x.documents.ordonnance ? 'Oui' : 'Non') },
    { titre: "Bulletin d'examen", valeur: (x) => (x.documents.examen ? 'Oui' : 'Non') },
    { titre: 'Arrêt de travail', valeur: (x) => (x.documents.arret ? 'Oui' : 'Non') },
    { titre: 'Hospitalisation', valeur: (x) => (x.documents.hospitalisation ? 'Oui' : 'Non') },
  ];

  return (
    <div className={c.page}>
      <header className={c.entete}>
        <div>
          <p className={c.surtitre}>{surtitre}</p>
          <h1 className={c.titre}>{titre}</h1>
        </div>
        {historique && (
          <div className={c.boutons}>
            <ExportExcel
              fichier={`historique_consultations${suffixeFichierPeriode(dateDebut, dateFin)}`}
              titre={periode ? `Historique des consultations (${periode})` : 'Historique des consultations'}
              module="CONSULTATION"
              lignes={filtrees}
              colonnes={colonnesExport}
              libelle={periode ? 'Exporter la période' : 'Exporter Excel'}
            />
            {periode && (
              <ExportExcel
                fichier="historique_consultations_complet"
                titre="Historique complet des consultations"
                module="CONSULTATION"
                lignes={liste ?? []}
                colonnes={colonnesExport}
                libelle="Tout exporter"
              />
            )}
          </div>
        )}
      </header>

      <section className={c.bloc}>
        {historique ? (
          <div className={s.barreHistorique}>
            <p className={s.description}>
              {description}
              {liste && <span className={s.compte}>{periode || recherche.trim() ? `${filtrees.length} / ${liste.length}` : liste.length}</span>}
            </p>
            <div className={s.filtresLigne}>
              <label className={`${s.recherche} ${s.rechercheLarge}`}>
                <FaSearch aria-hidden="true" />
                <input type="search" placeholder="Patient, code, motif…" value={recherche} onChange={(e) => setRecherche(e.target.value)} aria-label="Rechercher" />
              </label>
              <FiltreDates dateDebut={dateDebut} dateFin={dateFin} onChangeDebut={setDateDebut} onChangeFin={setDateFin} />
            </div>
          </div>
        ) : (
          <div className={s.barre}>
            <p className={s.description}>
              {description}
              {liste && <span className={s.compte}>{liste.length}</span>}
            </p>
            <label className={s.recherche}>
              <FaSearch aria-hidden="true" />
              <input type="search" placeholder="Patient, code, motif…" value={recherche} onChange={(e) => setRecherche(e.target.value)} aria-label="Rechercher" />
            </label>
          </div>
        )}

        {liste && liste.length === 0 ? (
          <div className={s.vide}>
            <Icone aria-hidden="true" />
            <strong>{videTitre}</strong>
            <p>{videTexte}</p>
          </div>
        ) : (
          <>
          <div className={c.tableWrap}>
            <table className={`${c.table} ${c.centre}`}>
              <thead>
                <tr>
                  <th scope="col">Patient</th>
                  <th scope="col">{historique ? 'Date' : 'Arrivée'}</th>
                  <th scope="col">Prestation</th>
                  <th scope="col">Motif</th>
                  <th scope="col">{historique ? 'Issue' : 'Statut'}</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {!liste && (
                  <tr>
                    <td colSpan={6} className={c.vide}>
                      Chargement…
                    </td>
                  </tr>
                )}
                {liste && filtrees.length === 0 && (
                  <tr>
                    <td colSpan={6} className={c.vide}>
                      Aucune consultation ne correspond à votre recherche.
                    </td>
                  </tr>
                )}
                {pg.lignes.map((x, i) => (
                  <motion.tr key={x.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 12) * 0.03 }}>
                    <td>
                      <span className={s.patient}>
                        <AvatarPatient patient={x.patient} />
                        <span>
                          <strong>{x.patient.nom}</strong>
                          <small>
                            {x.patient.code}
                            {age(x.patient.dateNaissance) ? ` · ${age(x.patient.dateNaissance)}` : ''}
                          </small>
                        </span>
                      </span>
                    </td>
                    <td>
                      {historique ? (
                        <span className={s.empile}>
                          <strong>{jour(x.creeLe)}</strong>
                          <small>{heure(x.creeLe)}</small>
                        </span>
                      ) : (
                        <span className={`${c.badge} ${c.badgeNeutre}`}>
                          <FaClock aria-hidden="true" /> {jour(x.creeLe) === jour(new Date().toISOString()) ? heure(x.creeLe) : `${jour(x.creeLe)} ${heure(x.creeLe)}`}
                        </span>
                      )}
                    </td>
                    <td>{x.prestation}</td>
                    <td className={s.motif}>{x.motif}</td>
                    <td>
                      <span className={s.statuts}>
                        {x.urgence && <span className={`${c.badge} ${s.badgeUrgence}`}>Urgence</span>}
                        {historique ? (
                          x.terminee ? (
                            <span className={`${c.badge} ${c.badgeOk}`}>{x.issue ?? 'Terminée'}</span>
                          ) : (
                            <span className={`${c.badge} ${s.badgeAttente}`}>Non terminée</span>
                          )
                        ) : (
                          <span className={`${c.badge} ${c.badgeOk}`}>Constantes prises</span>
                        )}
                        {historique && (x.documents.ordonnance || x.documents.examen || x.documents.arret || x.documents.hospitalisation) && (
                          <small className={s.documents}>
                            {[x.documents.ordonnance && 'Ordonnance', x.documents.examen && 'Examens', x.documents.arret && 'Arrêt', x.documents.hospitalisation && 'Hospitalisation']
                              .filter(Boolean)
                              .join(' · ')}
                          </small>
                        )}
                      </span>
                    </td>
                    <td>
                      <div className={c.actions} style={{ justifyContent: 'center' }}>
                        {/* Téléconsultation pas encore terminée : appel vidéo avec le patient / l'infirmier·ère */}
                        {x.teleconsultation && !x.terminee && (
                          <button type="button" className={`${c.secondaire} ${s.action}`} onClick={() => lancerAppelVideo(x.id)}>
                            <FaPhoneAlt aria-hidden="true" /> {x.appelEnCours ? 'Rejoindre' : 'Appeler'}
                          </button>
                        )}
                        <Link to={`/medecin/consultations/${x.id}`} className={`${x.terminee ? c.secondaire : c.principal} ${s.action}`}>
                        {x.terminee ? (
                          <>
                            <FaEye aria-hidden="true" /> Voir
                          </>
                        ) : (
                          <>
                            <FaPlay aria-hidden="true" /> Consulter
                          </>
                        )}
                        </Link>
                        {x.patient.id != null && (
                          <Link
                            to={`/medecin/patients/${x.patient.id}/dossier`}
                            className={`${c.secondaire} ${s.action}`}
                            title="Voir le dossier médical complet du patient"
                          >
                            <FaFolderOpen aria-hidden="true" /> Dossier
                          </Link>
                        )}
                      </div>
                    </td>
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationTableau pagination={pg} />
          </>
        )}
      </section>
    </div>
  );
}
