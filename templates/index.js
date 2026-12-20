'use strict';
const offers = require('./offers');
const video = require('./video');

const list = [video, offers];
const byId = {};
for (const t of list) byId[t.id] = t;

module.exports = { list, byId, get: (id) => byId[id] || null };
