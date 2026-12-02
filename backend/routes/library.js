const path = require('path');
const fs = require('fs');
const { LIBRARY_FILE, FRONTEND_DIR, readJson, writeJson } = require('../config');
const { requireAdmin } = require('../middleware/auth');
const { isDbConnected, getLibraryItems, saveLibraryItem, removeLibraryItem } = require('../db');

const FRONTEND_LIBRARY_FILE = path.join(FRONTEND_DIR, 'data', 'library.json');

function syncLocalJson(data) {
  writeJson(LIBRARY_FILE, data);
  try {
    const dir = path.dirname(FRONTEND_LIBRARY_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    writeJson(FRONTEND_LIBRARY_FILE, data);
  } catch {}
}

async function handleLibraryRoutes(req, res, pathname, body, sendJson) {
  // GET /api/library (Public)
  if (req.method === 'GET' && pathname === '/api/library') {
    const library = await getLibraryItems();
    return sendJson(res, 200, library);
  }

  // POST /api/items (Author Only)
  if (req.method === 'POST' && pathname === '/api/items') {
    if (!(await requireAdmin(req))) {
      return sendJson(res, 401, { error: 'Unauthorized: Author session required.' });
    }

    const { type, title, creator, date, rating, isAuthorPick, poster, back, portraitImageUrl, landscapeImageUrl, g, ov, url, fullText } = body || {};
    if (!title || !title.trim()) {
      return sendJson(res, 400, { error: 'Title is required.' });
    }

    const newItem = {
      id: (type || 'item') + '_' + Date.now(),
      type: type || 'story',
      title: title.trim(),
      creator: creator ? creator.trim() : 'Author',
      date: date ? String(date).trim() : new Date().getFullYear().toString(),
      rating: parseFloat(rating) || 9.5,
      isAuthorPick: Boolean(isAuthorPick),
      portraitImageUrl: portraitImageUrl || poster || '',
      landscapeImageUrl: landscapeImageUrl || back || poster || '',
      poster: portraitImageUrl || poster || '',
      back: landscapeImageUrl || back || portraitImageUrl || poster || '',
      g: Array.isArray(g) ? g : (g ? String(g).split(',').map(s => s.trim()) : ['Featured']),
      ov: ov ? ov.trim() : '',
      url: url ? url.trim() : '',
      fullText: fullText ? fullText.trim() : ''
    };

    if (isDbConnected()) {
      const saved = await saveLibraryItem(newItem);
      if (!saved) return sendJson(res, 500, { error: 'Failed to save item to the database.' });
      const allItems = await getLibraryItems();
      syncLocalJson(allItems);
    } else {
      const library = readJson(LIBRARY_FILE, []);
      library.unshift(newItem);
      syncLocalJson(library);
    }

    return sendJson(res, 200, { success: true, item: newItem });
  }

  // PUT /api/items/:id (Author Only)
  if (req.method === 'PUT' && pathname.startsWith('/api/items/')) {
    if (!(await requireAdmin(req))) {
      return sendJson(res, 401, { error: 'Unauthorized: Author session required.' });
    }

    const id = pathname.replace('/api/items/', '').trim();
    const currentItem = (await getLibraryItems()).find(item => item.id === id);
    if (!currentItem) {
      return sendJson(res, 404, { error: 'Item not found.' });
    }

    const updatedItem = {
      ...currentItem,
      ...body,
      id,
      title: typeof body.title === 'string' ? body.title.trim() : currentItem.title,
      creator: typeof body.creator === 'string' ? body.creator.trim() : currentItem.creator,
      portraitImageUrl: typeof body.portraitImageUrl === 'string' && body.portraitImageUrl.trim()
        ? body.portraitImageUrl
        : (currentItem.portraitImageUrl || currentItem.poster || ''),
      landscapeImageUrl: typeof body.landscapeImageUrl === 'string' && body.landscapeImageUrl.trim()
        ? body.landscapeImageUrl
        : (currentItem.landscapeImageUrl || currentItem.back || ''),
      poster: typeof body.portraitImageUrl === 'string' && body.portraitImageUrl.trim()
        ? body.portraitImageUrl
        : (currentItem.portraitImageUrl || currentItem.poster || ''),
      back: typeof body.landscapeImageUrl === 'string' && body.landscapeImageUrl.trim()
        ? body.landscapeImageUrl
        : (currentItem.landscapeImageUrl || currentItem.back || '')
    };

    if (!updatedItem.title) {
      return sendJson(res, 400, { error: 'Title is required.' });
    }

    if (isDbConnected()) {
      const saved = await saveLibraryItem(updatedItem);
      if (!saved) return sendJson(res, 500, { error: 'Failed to update item in the database.' });
      syncLocalJson(await getLibraryItems());
    } else {
      const library = readJson(LIBRARY_FILE, []);
      const itemIndex = library.findIndex(item => item.id === id);
      if (itemIndex < 0) return sendJson(res, 404, { error: 'Item not found.' });
      library[itemIndex] = updatedItem;
      syncLocalJson(library);
    }

    return sendJson(res, 200, { success: true, item: updatedItem });
  }

  // DELETE /api/items/:id (Author Only)
  if (req.method === 'DELETE' && pathname.startsWith('/api/items/')) {
    if (!(await requireAdmin(req))) {
      return sendJson(res, 401, { error: 'Unauthorized: Author session required.' });
    }

    const id = pathname.replace('/api/items/', '').trim();

    if (isDbConnected()) {
      const removed = await removeLibraryItem(id);
      if (!removed) {
        return sendJson(res, 404, { error: 'Item not found in Vault database.' });
      }
      const allItems = await getLibraryItems();
      syncLocalJson(allItems);
      return sendJson(res, 200, { success: true, message: 'Item deleted from Vault.' });
    } else {
      let library = readJson(LIBRARY_FILE, []);
      const initialLen = library.length;
      library = library.filter(it => it.id !== id);

      if (library.length === initialLen) {
        return sendJson(res, 404, { error: 'Item not found.' });
      }

      syncLocalJson(library);
      return sendJson(res, 200, { success: true, message: 'Item deleted from Vault.' });
    }
  }

  return false;
}

module.exports = { handleLibraryRoutes };
