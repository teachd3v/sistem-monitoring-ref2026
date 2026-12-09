import type { CurrentUser } from '../auth/permissions';
import { AppError, invalidInput, notFound } from '../errors';
import { bodyText, isCalendarDate } from '../input';
import {
  activatePeriod,
  copyCampaigns,
  countSetup,
  donationTypeExists,
  findCampaignClash,
  findManagedCampaign,
  insertCampaign,
  listManagedCampaigns,
  organIsActive,
  replaceTargets,
  saveCampaign,
  type CampaignFields,
  type ManagedCampaign,
  type TargetRow,
} from '../repositories/period-setup';
import { findPeriodById, listPeriodTargets, type Period, type PeriodTarget } from '../repositories/periods';
import { can, forbidden } from './access-scope';
import type { Clock } from './transactions';

const defaultClock: Clock = { now: () => new Date().toISOString(), newId: () => crypto.randomUUID() };
const MAX_TARGET_ROWS = 60;
const MAX_AMOUNT = 1_000_000_000_000_000;

async function managedPeriod(db: D1Database, user: CurrentUser, periodId: string): Promise<Period> {
  if (!can(user, 'periods:manage')) throw forbidden();
  const period = await findPeriodById(db, periodId);
  if (!period) throw notFound('Periode');
  return period;
}

export interface PeriodSetup {
  period: Period;
  campaigns: ManagedCampaign[];
  targets: PeriodTarget[];
}

export async function getPeriodSetup(db: D1Database, user: CurrentUser, periodId: string): Promise<PeriodSetup> {
  const period = await managedPeriod(db, user, periodId);
  const [campaigns, targets] = await Promise.all([listManagedCampaigns(db, period.id), listPeriodTargets(db, period.id)]);
  return { period, campaigns, targets };
}

async function readCampaign(db: D1Database, periodId: string, body: Record<string, unknown>, exceptId: string | null): Promise<CampaignFields> {
  const errors: Record<string, string> = {};
  const collect = <T>(read: () => T): T | null => {
    try {
      return read();
    } catch (error) {
      if (error instanceof AppError && error.details) Object.assign(errors, error.details);
      else throw error;
      return null;
    }
  };
  const name = collect(() => bodyText(body, 'name', { required: true, max: 100 }));
  const organId = collect(() => bodyText(body, 'organId', { required: true, max: 64 }));
  const defaultDonationType = collect(() => bodyText(body, 'defaultDonationType', { required: true, max: 64 }));
  const uniqueCode = collect(() => bodyText(body, 'uniqueCode', { max: 2 }));
  if (uniqueCode && !/^\d{2}$/.test(uniqueCode)) errors.uniqueCode = 'Dua angka, mis. 07. Kosongkan kalau tidak ada.';
  const isActive = body.isActive === undefined ? true : body.isActive === true;
  if (organId && !errors.organId && !(await organIsActive(db, organId))) errors.organId = 'Organ tidak ditemukan.';
  if (defaultDonationType && !errors.defaultDonationType && !(await donationTypeExists(db, defaultDonationType))) {
    errors.defaultDonationType = 'Jenis donasi tidak dikenal.';
  }
  if (name && !errors.name) {
    const clash = await findCampaignClash(db, periodId, name, uniqueCode && !errors.uniqueCode ? uniqueCode : null, exceptId);
    if (clash.nameTaken) errors.name = 'Nama ini sudah dipakai campaign lain di periode ini.';
    if (clash.codeOwner) errors.uniqueCode = `Kode ${uniqueCode} sudah dipakai "${clash.codeOwner}".`;
  }
  if (Object.keys(errors).length > 0) throw invalidInput('Periksa lagi isian yang ditandai.', errors);
  return { name: name!, organId: organId!, defaultDonationType: defaultDonationType!, uniqueCode: uniqueCode ?? null, isActive };
}

export async function createCampaign(db: D1Database, user: CurrentUser, periodId: string, body: Record<string, unknown>, clock: Clock = defaultClock) {
  const period = await managedPeriod(db, user, periodId);
  const fields = await readCampaign(db, period.id, body, null);
  const id = clock.newId();
  await insertCampaign(db, { id, periodId: period.id, ...fields }, { id: clock.newId(), userId: user.id, action: 'campaign.create', details: { ...fields } }, clock.now());
  return (await findManagedCampaign(db, id))!;
}

export async function updateCampaign(db: D1Database, user: CurrentUser, campaignId: string, body: Record<string, unknown>, clock: Clock = defaultClock) {
  if (!can(user, 'periods:manage')) throw forbidden();
  const before = await findManagedCampaign(db, campaignId);
  if (!before) throw notFound('Campaign');
  const fields = await readCampaign(db, before.periodId, body, before.id);
  const changes = Object.fromEntries(
    (Object.keys(fields) as (keyof CampaignFields)[])
      .filter(key => fields[key] !== before[key])
      .map(key => [key, { from: before[key], to: fields[key] }]),
  );
  if (Object.keys(changes).length > 0) {
    await saveCampaign(db, before.id, fields, { id: clock.newId(), userId: user.id, action: 'campaign.update', details: changes }, clock.now());
  }
  return (await findManagedCampaign(db, before.id))!;
}

export async function copyCampaignsFrom(db: D1Database, user: CurrentUser, periodId: string, body: Record<string, unknown>, clock: Clock = defaultClock) {
  const period = await managedPeriod(db, user, periodId);
  const fromPeriodId = bodyText(body, 'fromPeriodId', { required: true, max: 64 })!;
  if (fromPeriodId === period.id) throw invalidInput('Pilih periode lain sebagai sumber.', { fromPeriodId: 'Tidak boleh periode yang sama.' });
  if (!(await findPeriodById(db, fromPeriodId))) throw invalidInput('Periode sumber tidak ditemukan.', { fromPeriodId: 'Tidak ditemukan.' });
  return copyCampaigns(db, fromPeriodId, period.id, clock.newId, { id: clock.newId(), userId: user.id, action: 'period.campaigns_copy', details: null }, clock.now());
}

function readAmount(value: unknown): number | null {
  const number = typeof value === 'string' ? Number(value.replace(/[.\s]/g, '')) : value;
  return typeof number === 'number' && Number.isSafeInteger(number) && number >= 0 && number <= MAX_AMOUNT ? number : null;
}

/**
 * Target mingguan harus urut, tidak tumpang tindih, di dalam periode, dan target kumulatifnya
 * tidak turun. Kesalahan dikembalikan per baris (`targets.<n>.<kolom>`) supaya bisa ditandai di tabel.
 */
function readTargets(period: Period, body: Record<string, unknown>): TargetRow[] {
  const raw = body.targets;
  if (!Array.isArray(raw)) throw invalidInput('Data target tidak valid.');
  if (raw.length > MAX_TARGET_ROWS) throw invalidInput(`Maksimal ${MAX_TARGET_ROWS} baris target.`);
  const errors: Record<string, string> = {};
  const rows: TargetRow[] = [];
  const labels = new Set<string>();
  raw.forEach((item: unknown, index) => {
    const row = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const at = (field: string) => `targets.${index}.${field}`;
    const label = typeof row.label === 'string' ? row.label.trim() : '';
    const startsOn = typeof row.startsOn === 'string' ? row.startsOn : '';
    const endsOn = typeof row.endsOn === 'string' ? row.endsOn : '';
    const cumulativeTarget = readAmount(row.cumulativeTarget);
    if (!label) errors[at('label')] = 'Wajib diisi.';
    else if (label.length > 40) errors[at('label')] = 'Maksimal 40 karakter.';
    else if (labels.has(label.toLowerCase())) errors[at('label')] = 'Label sudah dipakai baris lain.';
    labels.add(label.toLowerCase());
    if (!isCalendarDate(startsOn)) errors[at('startsOn')] = 'Tanggal tidak valid.';
    else if (startsOn < period.startsOn || startsOn > period.endsOn) errors[at('startsOn')] = 'Di luar tanggal periode.';
    if (!isCalendarDate(endsOn)) errors[at('endsOn')] = 'Tanggal tidak valid.';
    else if (endsOn < period.startsOn || endsOn > period.endsOn) errors[at('endsOn')] = 'Di luar tanggal periode.';
    else if (isCalendarDate(startsOn) && endsOn < startsOn) errors[at('endsOn')] = 'Sebelum tanggal mulai.';
    if (cumulativeTarget === null) errors[at('cumulativeTarget')] = 'Isi angka rupiah bulat.';
    const previous = rows[index - 1];
    if (previous && !errors[at('startsOn')] && startsOn <= previous.endsOn) errors[at('startsOn')] = 'Tumpang tindih dengan baris sebelumnya.';
    if (previous && cumulativeTarget !== null && cumulativeTarget < previous.cumulativeTarget) {
      errors[at('cumulativeTarget')] = 'Target kumulatif tidak boleh turun.';
    }
    rows.push({ label, startsOn, endsOn, cumulativeTarget: cumulativeTarget ?? 0 });
  });
  if (Object.keys(errors).length > 0) throw invalidInput('Periksa lagi baris yang ditandai.', errors);
  return rows;
}

export async function saveTargets(db: D1Database, user: CurrentUser, periodId: string, body: Record<string, unknown>, clock: Clock = defaultClock) {
  const period = await managedPeriod(db, user, periodId);
  const targets = readTargets(period, body);
  await replaceTargets(
    db,
    period.id,
    targets,
    clock.newId,
    { id: clock.newId(), userId: user.id, action: 'period.targets_update', details: { rows: targets.length } },
    clock.now(),
  );
  return listPeriodTargets(db, period.id);
}

/**
 * Jadikan periode aktif. Mulai saat itu upload rekening koran, laporan event/kemitraan, dan
 * tampilan awal aplikasi memakai periode ini, jadi minimal harus sudah punya campaign aktif.
 */
export async function activatePeriodFor(db: D1Database, user: CurrentUser, periodId: string, clock: Clock = defaultClock) {
  const period = await managedPeriod(db, user, periodId);
  if (period.isActive) return period;
  const setup = await countSetup(db, period.id);
  if (setup.campaigns === 0) {
    throw new AppError('conflict', 'Periode ini belum punya campaign aktif. Tambahkan atau salin campaign dulu, supaya upload rekening koran bisa ditandai.');
  }
  await activatePeriod(db, period.id, { id: clock.newId(), userId: user.id, action: 'period.activate', details: { ...setup } }, clock.now());
  return (await findPeriodById(db, period.id))!;
}
