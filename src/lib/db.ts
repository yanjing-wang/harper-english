// IndexedDB 封装：素材、录音、打卡记录、九宫格故事板
// 不引入第三方库，避免额外依赖；所有数据只存在这台设备
import type { Clip, ContentPack, GuidePage, Material, Recording, Session, SrtBank, Storyboard, TeacherAudio } from './types';

const DB_NAME = 'family-speak-coach';
const DB_VERSION = 6;

export type StoreName = 'materials' | 'clips' | 'recordings' | 'sessions' | 'storyboards' | 'guides' | 'packs' | 'banks' | 'audios';

let dbPromise: Promise<IDBDatabase> | null = null;

export function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('这台设备的浏览器不支持本地数据库'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('materials')) {
        db.createObjectStore('materials', { keyPath: 'id' }).createIndex('createdAt', 'createdAt');
      }
      if (!db.objectStoreNames.contains('clips')) {
        db.createObjectStore('clips', { keyPath: 'id' }).createIndex('materialId', 'materialId');
      }
      if (!db.objectStoreNames.contains('recordings')) {
        const s = db.createObjectStore('recordings', { keyPath: 'id' });
        s.createIndex('date', 'date');
        s.createIndex('materialId', 'materialId');
      }
      if (!db.objectStoreNames.contains('sessions')) {
        db.createObjectStore('sessions', { keyPath: 'id' }).createIndex('date', 'date');
      }
      // v4 新增：一集的九宫格故事板，按 materialId 存一份，下次直接用不重算
      if (!db.objectStoreNames.contains('storyboards')) {
        db.createObjectStore('storyboards', { keyPath: 'materialId' });
      }
      // v6 新增：家长导入的导图页，一集可以有多张
      if (!db.objectStoreNames.contains('guides')) {
        db.createObjectStore('guides', { keyPath: 'id' }).createIndex('materialId', 'materialId');
      }
      // v8 新增：从 PDF 抽出来的八组内容包，按 materialId 存一份
      if (!db.objectStoreNames.contains('packs')) {
        db.createObjectStore('packs', { keyPath: 'materialId' });
      }
      // v9 新增：从 srt 字幕整理出来的题库，按 materialId 存一份
      if (!db.objectStoreNames.contains('banks')) {
        db.createObjectStore('banks', { keyPath: 'materialId' });
      }
      // v9 新增：老师原声 mp3，按 materialId 存一份
      if (!db.objectStoreNames.contains('audios')) {
        db.createObjectStore('audios', { keyPath: 'materialId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('打开本地数据库失败'));
    req.onblocked = () => reject(new Error('数据库被另一个标签页占用，请关掉其它页面再试'));
  });
  return dbPromise;
}

function run<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDB().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('本地数据库操作失败'));
      }),
  );
}

export function dbPut<T>(store: StoreName, value: T): Promise<IDBValidKey> {
  return run(store, 'readwrite', (s) => s.put(value as unknown as Record<string, unknown>));
}

export function dbGet<T>(store: StoreName, key: IDBValidKey): Promise<T | undefined> {
  return run<T | undefined>(store, 'readonly', (s) => s.get(key) as IDBRequest<T | undefined>);
}

export function dbAll<T>(store: StoreName): Promise<T[]> {
  return run<T[]>(store, 'readonly', (s) => s.getAll() as IDBRequest<T[]>);
}

export function dbDelete(store: StoreName, key: IDBValidKey): Promise<undefined> {
  return run<undefined>(store, 'readwrite', (s) => s.delete(key) as IDBRequest<undefined>);
}

export function dbCount(store: StoreName): Promise<number> {
  return run<number>(store, 'readonly', (s) => s.count());
}

export function dbClear(store: StoreName): Promise<undefined> {
  return run<undefined>(store, 'readwrite', (s) => s.clear() as IDBRequest<undefined>);
}

export async function getMaterials(): Promise<Material[]> {
  const list = await dbAll<Material>('materials');
  return list.sort((a, b) => b.createdAt - a.createdAt);
}

/** 兼容旧备份里的分句数据 */
export async function getClips(materialId: string): Promise<Clip[]> {
  const list = await dbAll<Clip>('clips');
  return list.filter((c) => c.materialId === materialId).sort((a, b) => a.order - b.order);
}

export async function getRecordings(): Promise<Recording[]> {
  const list = await dbAll<Recording>('recordings');
  return list.sort((a, b) => a.createdAt - b.createdAt);
}

export async function getSessions(): Promise<Session[]> {
  const list = await dbAll<Session>('sessions');
  return list.sort((a, b) => b.date.localeCompare(a.date));
}

export async function getStoryboard(materialId: string): Promise<Storyboard | null> {
  return (await dbGet<Storyboard>('storyboards', materialId)) ?? null;
}

export async function getStoryboards(): Promise<Storyboard[]> {
  return dbAll<Storyboard>('storyboards');
}

export async function getGuides(materialId: string): Promise<GuidePage[]> {
  const list = await dbAll<GuidePage>('guides');
  return list.filter((g) => g.materialId === materialId).sort((a, b) => a.createdAt - b.createdAt);
}

export async function getAllGuides(): Promise<GuidePage[]> {
  return dbAll<GuidePage>('guides');
}

export async function getPack(materialId: string): Promise<ContentPack | null> {
  return (await dbGet<ContentPack>('packs', materialId)) ?? null;
}

export async function getBank(materialId: string): Promise<SrtBank | null> {
  return (await dbGet<SrtBank>('banks', materialId)) ?? null;
}

export async function getTeacherAudio(materialId: string): Promise<TeacherAudio | null> {
  return (await dbGet<TeacherAudio>('audios', materialId)) ?? null;
}

export async function getTeacherAudios(): Promise<TeacherAudio[]> {
  return dbAll<TeacherAudio>('audios');
}

export async function getBanks(): Promise<SrtBank[]> {
  return dbAll<SrtBank>('banks');
}

export async function getPacks(): Promise<ContentPack[]> {
  return dbAll<ContentPack>('packs');
}

export async function deleteMaterialDeep(materialId: string): Promise<void> {
  const clips = await getClips(materialId);
  for (const c of clips) await dbDelete('clips', c.id);
  const recs = (await getRecordings()).filter((r) => r.materialId === materialId);
  for (const r of recs) await dbDelete('recordings', r.id);
  await dbDelete('storyboards', materialId);
  const guides = await getGuides(materialId);
  for (const g of guides) await dbDelete('guides', g.id);
  await dbDelete('packs', materialId);
  await dbDelete('banks', materialId);
  await dbDelete('audios', materialId);
  await dbDelete('materials', materialId);
}
