import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeAppearance,normalizeAppearanceStore,appearanceScope,themeTokens,contrast} from '../extension/lib/appearance.js';
test('legacy appearance is inherited independently by both sources',()=>{
 const all=normalizeAppearanceStore(null,{mode:'light',accent:'#123456'});assert.equal(all.local.mode,'light');assert.equal(all.file.accent,'#123456');all.local.accent='#abcdef';assert.equal(all.file.accent,'#123456');
});
test('saved source appearances keep different modes, colors and photos',()=>{
 const image='data:image/webp;base64,AAAA';const all=normalizeAppearanceStore({local:{mode:'dark',accent:'#123456',background:image,transparency:26},file:{mode:'light',accent:'#abcdef'}});
 assert.equal(all.local.background,image);assert.equal(all.local.transparency,26);assert.equal(all.file.background,null);assert.equal(all.file.mode,'light');assert.equal(all.file.accent,'#abcdef');
});
test('background preferences never accept a remote URL or executable image',()=>{
 for(const value of ['https://example.invalid/photo.png','data:image/svg+xml;base64,AAAA','data:image/png;base64,A','file:///photo.png','data:text/html;base64,AAAA','data:image/png;base64,AAAA);url(https://example.invalid)'])assert.equal(normalizeAppearance({background:value}).background,null);
});
test('background opacity input is bounded and defaults remain stable',()=>{
 for(const [value,expected] of [[-1,0],[101,100],[26.6,27],[NaN,75],['30',75],[Infinity,75]])assert.equal(normalizeAppearance({transparency:value}).transparency,expected);
 assert.equal(normalizeAppearance({background:'data:image/png;base64,'+'A'.repeat(1500000)}).background,null);
});
test('only the connected team source uses the team appearance scope',()=>{
 assert.equal(appearanceScope('file'),'file');for(const x of ['local',null,'native','__proto__'])assert.equal(appearanceScope(x),'local');
});

test('photo-backed light surfaces retain readable secondary text even over a black photo',()=>{const t=themeTokens({mode:'light',background:'data:image/webp;base64,AAAA'});assert(contrast(t.muted,'#e6e5e9')>=4.5);assert.equal(themeTokens({mode:'light'}).muted,'#706b7c');assert.equal(themeTokens({mode:'dark'}).muted,'#a3a0b4');});
