import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

const safeId = (value) => /^[a-f0-9-]{8,64}$/i.test(String(value || '')) ? String(value) : null;
const summary = (project) => ({id: project.id, name: project.name, articleUrl: project.articleUrl || project.article?.url || '', source: project.article?.source || '', thumbnail: project.scenes?.[0]?.userSelectedImageUrl || project.scenes?.[0]?.imageUrl || project.scenes?.[0]?.image || null, duration: (project.scenes || []).reduce((sum, scene) => sum + (Number(scene.duration) || 0), 0), sceneCount: project.scenes?.length || 0, createdAt: project.createdAt, updatedAt: project.updatedAt});

export function createProjectStore(root) {
  const directory = path.join(root, 'projects'); const snapshotsDir = path.join(directory, 'snapshots');
  const ensure = () => Promise.all([fs.mkdir(directory, {recursive: true}), fs.mkdir(snapshotsDir, {recursive: true})]);
  const filename = (id) => path.join(directory, `${id}.json`);
  async function save(input, {snapshot = false} = {}) {
    await ensure(); const now = new Date().toISOString(); const id = safeId(input?.id || input?.projectId) || crypto.randomUUID();
    let previous = null; try { previous = JSON.parse(await fs.readFile(filename(id), 'utf8')); } catch { /* new project */ }
    if (snapshot && previous) {
      const folder = path.join(snapshotsDir, id); await fs.mkdir(folder, {recursive: true});
      await fs.writeFile(path.join(folder, `${Date.now()}.json`), JSON.stringify(previous, null, 2));
      const versions = (await fs.readdir(folder)).filter((name) => name.endsWith('.json')).sort().reverse();
      await Promise.all(versions.slice(10).map((name) => fs.rm(path.join(folder, name), {force: true})));
    }
    const project = {...input, id, projectId: id, name: String(input?.name || input?.article?.title || 'Dự án chưa đặt tên').slice(0, 120), articleUrl: input?.articleUrl || input?.article?.url || '', createdAt: previous?.createdAt || input?.createdAt || now, updatedAt: now};
    await fs.writeFile(filename(id), JSON.stringify(project, null, 2)); return project;
  }
  async function get(id) { const valid = safeId(id); if (!valid) return null; try { return JSON.parse(await fs.readFile(filename(valid), 'utf8')); } catch { return null; } }
  async function list() { await ensure(); const names = (await fs.readdir(directory)).filter((name) => name.endsWith('.json')); const projects = (await Promise.all(names.map(async (name) => { try { return summary(JSON.parse(await fs.readFile(path.join(directory, name), 'utf8'))); } catch { return null; } }))).filter(Boolean); return projects.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt))).slice(0, 30); }
  async function remove(id) { const valid = safeId(id); if (!valid) return false; await fs.rm(filename(valid), {force: true}); await fs.rm(path.join(snapshotsDir, valid), {recursive: true, force: true}); return true; }
  async function duplicate(id) { const project = await get(id); if (!project) return null; delete project.id; delete project.projectId; return save({...project, name: `${project.name} — Bản sao`, createdAt: null}); }
  async function snapshots(id) { const valid = safeId(id); if (!valid) return []; try { return (await fs.readdir(path.join(snapshotsDir, valid))).filter((name) => name.endsWith('.json')).sort().reverse().map((name) => ({id: name.replace('.json', ''), createdAt: new Date(Number(name.replace('.json', ''))).toISOString()})); } catch { return []; } }
  async function restore(id, version) { const valid = safeId(id); if (!valid || !/^\d+$/.test(version)) return null; try { const project = JSON.parse(await fs.readFile(path.join(snapshotsDir, valid, `${version}.json`), 'utf8')); return save({...project, id: valid}, {snapshot: true}); } catch { return null; } }
  return {ensure, save, get, list, remove, duplicate, snapshots, restore};
}
