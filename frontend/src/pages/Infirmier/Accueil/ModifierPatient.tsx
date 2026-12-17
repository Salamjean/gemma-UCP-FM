import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FaBaby, FaSave, FaTimes, FaUserEdit } from 'react-icons/fa';
import SelectRecherche from '../../../components/SelectRecherche';
import { alerte, messageErreur } from '../../../services/alertes';
import { apiAgent, type EspaceAgent } from '../../../services/api';
import c from '../../../styles/espace.module.css';
import type { PatientIdentite } from '../../../types';
import s from './Accueil.module.css';
import { calculerAgeDepuisDate, calculerDateDepuisAge, type UniteAge } from './InscrirePatient';
import m from './ModifierPatient.module.css';

const SITUATIONS = [
  { id: 'celibataire', libelle: 'Célibataire' },
  { id: 'marie', libelle: 'Marié(e)' },
  { id: 'concubinage', libelle: 'Concubinage' },
  { id: 'divorce', libelle: 'Divorcé(e)' },
  { id: 'veuf', libelle: 'Veuf / veuve' },
];

const tel = (v: string) => v.replace(/\D/g, '').slice(0, 10);

interface Props {
  espace?: EspaceAgent;
  patientId: number;
  /** Localités (résidence, lieu de naissance) déjà chargées par la page */
  localites?: { id: number; nom: string }[];
  onFermer: () => void;
  onEnregistre: (nomComplet: string) => void;
}

/**
 * PARTAGÉ (infirmier·ère / médecin) — METTRE À JOUR LES INFORMATIONS D'UN PATIENT
 * Pour un nouveau-né déclaré à la naissance (« NOUVEAU-NÉ DE … ») : nom et prénoms donnés le jour où il revient pour des soins.
 * Le numéro de dossier (DM) ne change pas.
 */
export default function ModifierPatient({ espace = 'infirmier', patientId, localites = [], onFermer, onEnregistre }: Props) {
  const source = apiAgent(espace);
  const [p, setP] = useState<PatientIdentite | null>(null);
  const [localitesChargees, setLocalitesChargees] = useState<{ id: number; nom: string }[]>(localites);
  const [age, setAge] = useState('');
  const [uniteAge, setUniteAge] = useState<UniteAge>('ans');
  const [telephonePartage, setTelephonePartage] = useState(false);
  const [verifier, setVerifier] = useState(false);
  const [envoi, setEnvoi] = useState(false);

  // Verrouillage du défilement arrière-plan + fermeture à la touche Échap
  useEffect(() => {
    const precedent = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape' && !envoi) onFermer();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = precedent;
      window.removeEventListener('keydown', onKey);
    };
  }, [envoi, onFermer]);

  // Charge automatiquement les localités si la page appelante (ex. Dossier médical) ne les a pas fournies
  useEffect(() => {
    if (localites.length > 0) {
      setLocalitesChargees(localites);
      return;
    }
    let actif = true;
    source.patients
      .optionsAccueil()
      .then((opt) => {
        if (actif && opt?.localites) setLocalitesChargees(opt.localites);
      })
      .catch(() => undefined);
    return () => {
      actif = false;
    };
  }, [localites.length]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let actif = true;
    source.patients
      .identite(patientId)
      .then((x) => {
        if (!actif) return;
        // Nouveau-né : le nom provisoire « NOUVEAU-NÉ DE … » est vidé pour saisir le vrai nom
        setP(x.nouveauNe ? { ...x, nom: '', prenom: x.prenom } : x);
        if (x.dateNaissance) {
          const res = calculerAgeDepuisDate(x.dateNaissance);
          setAge(res.age);
          setUniteAge(res.unite);
        } else {
          setAge('');
          setUniteAge('ans');
        }
      })
      .catch((e) => {
        alerte.echec(messageErreur(e));
        onFermer();
      });
    return () => {
      actif = false;
    };
  }, [patientId]); // eslint-disable-line react-hooks/exhaustive-deps

  const maj = (patch: Partial<PatientIdentite>) => setP((x) => (x ? { ...x, ...patch } : x));
  const ko = (cond: boolean) => (verifier && cond ? s.invalide : '');

  const saisirDate = (v: string) => {
    maj({ dateNaissance: v || null });
    const res = calculerAgeDepuisDate(v);
    setAge(res.age);
    setUniteAge(res.unite);
  };

  const saisirAge = (v: string) => {
    const a = v.replace(/\D/g, '').slice(0, 3);
    setAge(a);
    maj({ dateNaissance: calculerDateDepuisAge(a, uniteAge) || null });
  };

  const changerUniteAge = (u: UniteAge) => {
    setUniteAge(u);
    if (age !== '') maj({ dateNaissance: calculerDateDepuisAge(age, u) || null });
  };

  const enregistrer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!p) return;
    setVerifier(true);
    const erreur =
      !p.anonymeVih && !p.nom.trim()
        ? 'Le nom est obligatoire.'
        : !p.anonymeVih && !p.prenom.trim()
          ? 'Le prénom est obligatoire.'
          : !p.genre
            ? 'Choisissez le sexe.'
            : p.telephone && p.telephone.length !== 10
              ? 'Le téléphone doit contenir 10 chiffres.'
              : p.contact2 && p.contact2.length !== 10
                ? 'Le 2e contact doit contenir 10 chiffres.'
                : p.urgenceTelephone && p.urgenceTelephone.length !== 10
                  ? 'Le téléphone de la personne à prévenir doit contenir 10 chiffres.'
                  : null;
    if (erreur) return void alerte.echec(erreur);
    setEnvoi(true);
    try {
      const vide = (x: string | null) => (x && x.trim() ? x.trim() : undefined);
      const r = await source.patients.modifier(p.id, {
        anonymeVih: p.anonymeVih || undefined,
        nom: p.anonymeVih ? undefined : p.nom.trim(),
        prenom: p.anonymeVih ? undefined : p.prenom.trim(),
        genre: p.genre as 'masculin' | 'feminin',
        dateNaissance: vide(p.dateNaissance),
        telephone: vide(p.telephone),
        telephonePartage: telephonePartage || undefined,
        contact2: vide(p.contact2),
        situationMatrimoniale: p.situationMatrimoniale ?? undefined,
        numCmu: vide(p.numCmu),
        profession: vide(p.profession),
        adresse: vide(p.adresse),
        lieuNaissance: p.lieuNaissance ?? undefined,
        lieuNaissanceLibre: !p.lieuNaissance ? vide(p.lieuNaissanceLibre ?? null) : undefined,
        residence: p.residence ?? undefined,
        residenceLibre: !p.residence ? vide(p.residenceLibre ?? null) : undefined,
        urgenceNom: vide(p.urgenceNom),
        urgenceTelephone: vide(p.urgenceTelephone),
        urgenceLien: vide(p.urgenceLien),
      });
      alerte.succes(r.message);
      onEnregistre(r.nomComplet);
    } catch (err) {
      alerte.echec(messageErreur(err));
    } finally {
      setEnvoi(false);
    }
  };

  const lieux = localitesChargees.map((l) => ({ id: l.id, name: l.nom }));

  const contenu = (
    <AnimatePresence>
      <motion.div className={m.voile} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => !envoi && onFermer()}>
        <motion.form
          className={m.fenetre}
          initial={{ y: 16, opacity: 0, scale: 0.98 }}
          animate={{ y: 0, opacity: 1, scale: 1 }}
          transition={{ duration: 0.2 }}
          onClick={(e) => e.stopPropagation()}
          onSubmit={enregistrer}
          noValidate
          role="dialog"
          aria-modal="true"
          aria-labelledby="titre-maj-patient"
        >
          <header className={m.haut}>
            <span className={m.icone}>{p?.nouveauNe ? <FaBaby aria-hidden="true" /> : <FaUserEdit aria-hidden="true" />}</span>
            <div>
              <h2 id="titre-maj-patient">Mettre à jour les informations</h2>
              <p>{p ? `Dossier ${p.code ?? '—'} · le numéro de dossier (DM) ne change pas` : 'Chargement…'}</p>
            </div>
            <button type="button" className={m.fermer} onClick={onFermer} disabled={envoi} aria-label="Fermer">
              <FaTimes />
            </button>
          </header>

          {!p ? (
            <div className={m.corps}>
              <p className={c.vide}>Chargement du dossier…</p>
            </div>
          ) : (
            <div className={m.corps}>
              {p.nouveauNe && (
                <p className={m.bandeau}>
                  <FaBaby aria-hidden="true" /> Nouveau-né{p.mere ? ` de ${p.mere.nom}` : ''} : saisissez son nom et ses prénoms (déclarés à l’état civil).
                </p>
              )}

              <section className={m.section}>
                <h3 className={m.titre}>Identité</h3>
                <div className={m.grille}>
                  {p.anonymeVih ? (
                    <>
                      <div className={s.champ}>
                        <label htmlFor="maj-dm-anonyme">Identifiant (Dossier anonyme)</label>
                        <input id="maj-dm-anonyme" value={p.code ?? p.nom} disabled title="Dossier confidentiel identifié par son DM" />
                      </div>
                      {p.idPvvih && (
                        <div className={s.champ}>
                          <label htmlFor="maj-id-pvvih">ID PVVIH</label>
                          <input id="maj-id-pvvih" value={p.idPvvih} disabled title="Identifiant PVVIH du dossier" />
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className={`${s.champ} ${ko(!p.nom.trim())}`}>
                        <label htmlFor="maj-nom">
                          Nom <span className={s.requis}>*</span>
                        </label>
                        <input id="maj-nom" maxLength={191} placeholder="Ex. KOUASSI" value={p.nom} onChange={(e) => maj({ nom: e.target.value })} autoFocus />
                      </div>
                      <div className={`${s.champ} ${ko(!p.prenom.trim())}`}>
                        <label htmlFor="maj-prenom">
                          Prénom(s) <span className={s.requis}>*</span>
                        </label>
                        <input id="maj-prenom" maxLength={191} placeholder="Ex. Aya Marie" value={p.prenom} onChange={(e) => maj({ prenom: e.target.value })} />
                      </div>
                    </>
                  )}
                  <div className={`${s.champ} ${ko(!p.genre)}`}>
                    <span className={s.etiquette}>
                      Sexe <span className={s.requis}>*</span>
                    </span>
                    <div className={`${s.choix} ${m.choixSexe}`} role="radiogroup" aria-label="Sexe">
                      {(['masculin', 'feminin'] as const).map((g) => (
                        <button key={g} type="button" role="radio" aria-checked={p.genre === g} className={`${s.option} ${p.genre === g ? s.optionActive : ''}`} onClick={() => maj({ genre: g })}>
                          {g === 'masculin' ? 'Masculin' : 'Féminin'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className={s.champ}>
                    <label htmlFor="maj-naissance">Date de naissance ou âge</label>
                    <div className={`${s.dateAge} ${m.dateAgeCompact}`}>
                      <input
                        id="maj-naissance"
                        type="date"
                        max={new Date().toISOString().slice(0, 10)}
                        value={p.dateNaissance ?? ''}
                        onChange={(e) => saisirDate(e.target.value)}
                      />
                      <span className={s.age} title="Âge si la date de naissance est inconnue (en ans, mois ou jours)">
                        <input
                          inputMode="numeric"
                          placeholder="Âge"
                          value={age}
                          onChange={(e) => saisirAge(e.target.value)}
                          aria-label="Âge du patient (en ans, mois ou jours)"
                        />
                        <select value={uniteAge} onChange={(e) => changerUniteAge(e.target.value as UniteAge)} aria-label="Unité de l'âge">
                          <option value="ans">ans</option>
                          <option value="mois">mois</option>
                          <option value="jours">jours</option>
                        </select>
                      </span>
                    </div>
                  </div>
                  <div className={s.champ}>
                    <label htmlFor="maj-lieu">Lieu de naissance</label>
                    <SelectRecherche
                      id="maj-lieu"
                      options={lieux}
                      value={p.lieuNaissance}
                      onChange={(id) => maj({ lieuNaissance: id, lieuNaissanceLibre: null, lieuNaissanceNom: null })}
                      valeurLibre={p.lieuNaissanceLibre ?? (!p.lieuNaissance ? p.lieuNaissanceNom ?? undefined : undefined)}
                      onSaisieLibre={(txt) => maj({ lieuNaissanceLibre: txt || null })}
                      placeholder="-- Choisir ou saisir --"
                      placeholderRecherche="Rechercher ou saisir une ville…"
                      aucunResultat="Aucune localité"
                      optionVide="Non renseigné"
                    />
                  </div>
                  {!p.nouveauNe && (
                    <div className={s.champ}>
                      <label htmlFor="maj-situation">Situation matrimoniale</label>
                      <select id="maj-situation" className={s.select} value={p.situationMatrimoniale ?? ''} onChange={(e) => maj({ situationMatrimoniale: e.target.value || null })}>
                        <option value="">— Non renseignée —</option>
                        {SITUATIONS.map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.libelle}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              </section>

              <section className={m.section}>
                <h3 className={m.titre}>Contacts & coordonnées</h3>
                <div className={m.grille}>
                  <div className={`${s.champ} ${ko(!!p.telephone && p.telephone.length !== 10)}`}>
                    <div className={s.labelAvecCase}>
                      <label htmlFor="maj-tel">Téléphone{p.nouveauNe ? ' (parent)' : ''}</label>
                      <label className={s.caseInline} title="Cocher pour autoriser un numéro déjà enregistré (ex. numéro d'un parent)">
                        <input type="checkbox" checked={telephonePartage} onChange={(e) => setTelephonePartage(e.target.checked)} />
                        <span>N° parent / existant</span>
                      </label>
                    </div>
                    <input id="maj-tel" inputMode="numeric" placeholder="0700000000" value={p.telephone ?? ''} onChange={(e) => maj({ telephone: tel(e.target.value) || null })} />
                  </div>
                  <div className={`${s.champ} ${ko(!!p.contact2 && p.contact2.length !== 10)}`}>
                    <label htmlFor="maj-tel2">2e contact</label>
                    <input id="maj-tel2" inputMode="numeric" placeholder="0500000000" value={p.contact2 ?? ''} onChange={(e) => maj({ contact2: tel(e.target.value) || null })} />
                  </div>
                  <div className={s.champ}>
                    <label htmlFor="maj-residence">Résidence actuelle</label>
                    <SelectRecherche
                      id="maj-residence"
                      options={lieux}
                      value={p.residence}
                      onChange={(id) => maj({ residence: id, residenceLibre: null, residenceNom: null })}
                      valeurLibre={p.residenceLibre ?? (!p.residence ? p.residenceNom ?? undefined : undefined)}
                      onSaisieLibre={(txt) => maj({ residenceLibre: txt || null })}
                      placeholder="-- Choisir ou saisir --"
                      placeholderRecherche="Rechercher ou saisir une ville…"
                      aucunResultat="Aucune localité"
                      optionVide="Non renseignée"
                    />
                  </div>
                  <div className={s.champ}>
                    <label htmlFor="maj-adresse">Adresse</label>
                    <input id="maj-adresse" maxLength={191} placeholder="Quartier, rue…" value={p.adresse ?? ''} onChange={(e) => maj({ adresse: e.target.value || null })} />
                  </div>
                  <div className={s.champ}>
                    <label htmlFor="maj-cmu">N° CMU</label>
                    <input id="maj-cmu" maxLength={191} value={p.numCmu ?? ''} onChange={(e) => maj({ numCmu: e.target.value || null })} />
                  </div>
                  {!p.nouveauNe && (
                    <div className={s.champ}>
                      <label htmlFor="maj-profession">Profession</label>
                      <input id="maj-profession" maxLength={191} value={p.profession ?? ''} onChange={(e) => maj({ profession: e.target.value || null })} />
                    </div>
                  )}
                </div>
              </section>

              <section className={m.section}>
                <h3 className={m.titre}>Personne à prévenir</h3>
                <div className={m.grille}>
                  <div className={s.champ}>
                    <label htmlFor="maj-urg-nom">Nom</label>
                    <input id="maj-urg-nom" maxLength={191} value={p.urgenceNom ?? ''} onChange={(e) => maj({ urgenceNom: e.target.value || null })} />
                  </div>
                  <div className={`${s.champ} ${ko(!!p.urgenceTelephone && p.urgenceTelephone.length !== 10)}`}>
                    <label htmlFor="maj-urg-tel">Téléphone</label>
                    <input id="maj-urg-tel" inputMode="numeric" placeholder="0700000000" value={p.urgenceTelephone ?? ''} onChange={(e) => maj({ urgenceTelephone: tel(e.target.value) || null })} />
                  </div>
                  <div className={s.champ}>
                    <label htmlFor="maj-urg-lien">Lien</label>
                    <input id="maj-urg-lien" maxLength={191} placeholder="Mère, père, conjoint…" value={p.urgenceLien ?? ''} onChange={(e) => maj({ urgenceLien: e.target.value || null })} />
                  </div>
                </div>
              </section>
            </div>
          )}

          <footer className={m.pied}>
            <button type="button" className={c.secondaire} onClick={onFermer} disabled={envoi}>
              Annuler
            </button>
            <button type="submit" className={c.principal} disabled={envoi || !p}>
              <FaSave aria-hidden="true" /> {envoi ? 'Enregistrement…' : 'Enregistrer'}
            </button>
          </footer>
        </motion.form>
      </motion.div>
    </AnimatePresence>
  );

  return typeof document !== 'undefined' ? createPortal(contenu, document.body) : contenu;
}
