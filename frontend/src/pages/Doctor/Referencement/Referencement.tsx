import { motion } from 'framer-motion';
import { useEffect, useMemo, useState } from 'react';
import { FaEye, FaFileMedicalAlt, FaHandHoldingMedical, FaSearch, FaShareSquare, FaStethoscope, FaSyncAlt } from 'react-icons/fa';
import { Link, useNavigate } from 'react-router-dom';
import { PaginationTableau, usePagination } from '../../../components/Pagination';
import { alerte, messageErreur } from '../../../services/alertes';
import { apiReferencement } from '../../../services/api';
import c from '../../../styles/espace.module.css';
import type { DoctorReferencesRecues, ReferenceDisponible } from '../../../types';
import { age } from '../../Infirmier/GestionPatients/DossierMedical/outils';
import tab from '../Consultations/Consultations.module.css';
import { AvatarPatient, heure, jour } from '../Consultations/ListeConsultations';
import Chrono from '../Telemedecine/Chrono';
import { FiltreStatut } from '../Telemedecine/FiltreType';
import s from '../Telemedecine/Telemedecine.module.css';

/**
 * MÉDECIN / INFIRMIER·ÈRE > RÉFÉRENCEMENT
 * Regroupe les demandes dont l'issue de consultation est « Référence » :
 *   - en haut : patients référés au service (sans destinataire), à prendre en charge ;
 *   - en bas  : patients référés attribués à l'agent (et, côté infirmier·ère, références émises).
 */
export default function Referencement({ espace = 'medecin' }: { espace?: 'medecin' | 'infirmier' } = {}) {
  const navigate = useNavigate();
  const estInfirmier = espace === 'infirmier';
  const base = estInfirmier ? '/infirmier' : '/medecin';
  const urlConsultation = (id: number) => (estInfirmier ? `/infirmier/consultations/medicale/${id}` : `/medecin/consultations/${id}`);
  const source = useMemo(() => apiReferencement(espace), [espace]);

  const [filtre, setFiltre] = useState<'en-attente' | 'terminees'>('en-attente');
  const [disponibles, setDisponibles] = useState<ReferenceDisponible[] | null>(null);
  const [data, setData] = useState<DoctorReferencesRecues | null>(null);
  const [prise, setPrise] = useState<number | null>(null);
  const [recherche, setRecherche] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let actif = true;
    source
      .disponibles()
      .then((d) => {
        if (actif) setDisponibles(d);
      })
      .catch(() => {
        if (actif) setDisponibles([]);
      });
    return () => {
      actif = false;
    };
  }, [source, tick]);

  useEffect(() => {
    let actif = true;
    source
      .recues(filtre)
      .then((d) => {
        if (actif) setData(d);
      })
      .catch((e) => {
        if (actif) alerte.echec(`Impossible de charger les référencements : ${messageErreur(e)}`);
      });
    const t = setInterval(() => setTick((x) => x + 1), 30000);
    return () => {
      actif = false;
      clearInterval(t);
    };
  }, [source, filtre, tick]);

  const prendreReference = async (x: ReferenceDisponible) => {
    if (!window.confirm(`Prendre en charge ${x.patient.nom}, référé(e) à votre service ? Il / elle vous sera attribué(e).`)) return;
    setPrise(x.referenceId);
    try {
      const r = await source.prendre(x.referenceId);
      alerte.succes(r.message);
      navigate(urlConsultation(r.consultationId));
    } catch (e) {
      alerte.echec(messageErreur(e));
      setTick((t) => t + 1);
    } finally {
      setPrise(null);
    }
  };

  const liste = useMemo(() => {
    const q = recherche.trim().toLowerCase();
    return (data?.liste ?? []).filter(
      (x) =>
        !q ||
        [x.patient.nom, x.patient.code, x.code, x.motif ?? '', x.referePar ?? '', x.hopital ?? '', x.service ?? ''].some((v) =>
          String(v).toLowerCase().includes(q),
        ),
    );
  }, [data, recherche]);

  const pg = usePagination(liste);
  const nbAPrendre = disponibles?.length ?? 0;

  return (
    <div className={c.page}>
      <header className={c.entete}>
        <div>
          <p className={c.surtitre}>Référencement</p>
          <h1 className={c.titre}>Demandes de référencement</h1>
        </div>
        <div className={c.boutons}>
          <button type="button" className={c.secondaire} onClick={() => setTick((x) => x + 1)}>
            <FaSyncAlt aria-hidden="true" /> Actualiser
          </button>
        </div>
      </header>

      {/* --- Références adressées au service (non encore attribuées) --- */}
      {nbAPrendre > 0 && (
        <section className={c.bloc}>
          <h2 className={s.titreSection}>
            <FaShareSquare aria-hidden="true" /> Références adressées à mon service à prendre en charge <span>{nbAPrendre}</span>
          </h2>
          <div className={c.tableWrap}>
            <table className={`${c.table} ${c.centre}`}>
              <thead>
                <tr>
                  <th scope="col">Patient</th>
                  <th scope="col">Référence</th>
                  <th scope="col">Motif</th>
                  <th scope="col">Référé par</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {(disponibles ?? []).map((x) => (
                  <tr key={`ref-${x.referenceId}`}>
                    <td>
                      <span className={tab.patient}>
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
                      <span className={tab.empile}>
                        <span className={`${c.badge} ${c.badgeNeutre}`}>Référence {x.externe ? 'externe' : 'interne'}</span>
                        {x.code && <small>{x.code}</small>}
                        <Chrono compact recueLe={x.recueLe} date={null} heure={null} />
                      </span>
                    </td>
                    <td className={tab.motif}>{x.motif ?? '—'}</td>
                    <td>
                      <span className={tab.empile}>
                        <strong>{x.referePar ?? '—'}</strong>
                        {x.hopital && <small>{x.hopital}</small>}
                      </span>
                    </td>
                    <td>
                      <span className={s.actionsLigne}>
                        <Link to={`${base}/consultations/reference/${x.referenceId}`} className={`${c.secondaire} ${tab.action}`}>
                          <FaFileMedicalAlt aria-hidden="true" /> Fiche
                        </Link>
                        <button
                          type="button"
                          className={`${c.principal} ${tab.action}`}
                          onClick={() => void prendreReference(x)}
                          disabled={prise === x.referenceId}
                        >
                          <FaHandHoldingMedical aria-hidden="true" /> {prise === x.referenceId ? 'Attribution…' : 'Prendre en charge'}
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* --- Références attribuées (ou émises côté infirmier·ère) --- */}
      <section className={c.bloc}>
        <div className={s.barreOutils}>
          <label className={s.rechercheListe}>
            <FaSearch aria-hidden="true" />
            <input
              type="search"
              placeholder="Rechercher par patient, N° dossier, N° référence, motif ou demandeur…"
              value={recherche}
              onChange={(e) => setRecherche(e.target.value)}
              aria-label="Rechercher un référencement"
            />
          </label>
          <FiltreStatut
            valeur={filtre}
            onChange={(v) => setFiltre(v)}
            compteurs={{ 'en-attente': data?.compteurs.enAttente ?? null, terminees: data?.compteurs.terminees ?? null }}
          />
        </div>

        {!data ? (
          <p className={c.vide}>Chargement…</p>
        ) : liste.length === 0 ? (
          <div className={s.vide}>
            <FaShareSquare aria-hidden="true" />
            <strong>
              {recherche
                ? 'Aucun référencement ne correspond à cette recherche'
                : filtre === 'terminees'
                  ? 'Aucun référencement terminé'
                  : 'Aucun référencement en attente'}
            </strong>
            <p>Les demandes dont l’issue de consultation est « Référence » apparaîtront ici.</p>
          </div>
        ) : (
          <>
            <div className={c.tableWrap}>
              <table className={`${c.table} ${c.centre}`}>
                <thead>
                  <tr>
                    <th scope="col">Patient</th>
                    <th scope="col">Référence</th>
                    <th scope="col">Date</th>
                    <th scope="col">Motif</th>
                    <th scope="col">{estInfirmier ? 'Origine / Destination' : 'Référé par'}</th>
                    <th scope="col">Statut</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pg.lignes.map((x, i) => {
                    const emise = x.sens === 'emise';
                    return (
                      <motion.tr
                        key={`${x.sens ?? 'recue'}-${x.referenceId}`}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: Math.min(i, 12) * 0.03 }}
                      >
                        <td>
                          <span className={tab.patient}>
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
                          <span className={tab.empile}>
                            <span className={`${c.badge} ${emise ? s.badgeType : c.badgeNeutre}`}>
                              {emise ? 'Envoyée' : 'Reçue'} · {x.externe ? 'externe' : 'interne'}
                            </span>
                            <small>{x.code}</small>
                          </span>
                        </td>
                        <td>
                          <span className={tab.empile}>
                            <strong>{jour(x.recueLe)}</strong>
                            <small>{heure(x.recueLe)}</small>
                            {!x.terminee && <Chrono compact recueLe={x.recueLe} date={null} heure={null} />}
                          </span>
                        </td>
                        <td className={tab.motif}>{x.motif ?? '—'}</td>
                        <td>
                          <span className={tab.empile}>
                            <strong>{x.referePar ?? '—'}</strong>
                            {x.hopital && <small>{x.hopital}</small>}
                          </span>
                        </td>
                        <td>
                          <span className={`${c.badge} ${x.terminee ? c.badgeOk : s.badgeAttente}`}>
                            {x.terminee ? (x.issue ?? 'Terminée') : 'En attente'}
                          </span>
                        </td>
                        <td>
                          <span className={s.actionsLigne}>
                            <Link to={`${base}/consultations/reference/${x.referenceId}`} className={`${c.secondaire} ${tab.action}`}>
                              <FaFileMedicalAlt aria-hidden="true" /> Fiche
                            </Link>
                            <Link
                              to={urlConsultation(x.consultationId)}
                              className={`${x.terminee || emise ? c.secondaire : c.principal} ${tab.action}`}
                            >
                              {x.terminee || emise ? <FaEye aria-hidden="true" /> : <FaStethoscope aria-hidden="true" />}{' '}
                              {x.terminee || emise ? 'Voir' : 'Consulter'}
                            </Link>
                          </span>
                        </td>
                      </motion.tr>
                    );
                  })}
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

export const ReferencementInfirmier = () => <Referencement espace="infirmier" />;
