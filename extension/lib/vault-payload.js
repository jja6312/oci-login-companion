import {normalizeConfig} from './model.js';
import {normalizeCatalog} from './cli-model.js';
export function normalizeVaultPayload(raw){return raw?.kind==='cli'?normalizeCatalog(raw):normalizeConfig(raw);}
