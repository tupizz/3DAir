// File boundary shared by public export and the PR handbook check.
// New asset classes require an explicit review of provenance and distribution.
const exact = new Set([
 '.gitignore','.gitattributes','.env.example','AGENTS.md','CONTRIBUTING.md','README.md','LICENSE.md','THIRD_PARTY.md',
 'index.html','aircraft-credits.html','evaluation.html','requests.html','fleet.html','package.json','package-lock.json','vite.config.js',
 'assets/profiles/b712.json','assets/profiles/c68a.json','assets/aircraft-sources.json','assets/inputs.lock.json','assets/reference-index.json','assets/library.lock.json','assets/web.lock.json',
 'docs/model-gaps.csv','docs/exterior.png','docs/delta-new-york.jpg','docs/experimental.svg',
 'tests/inspect.html','src/type-data.json','src/editable-types.json','server/runways.json','tools/landing-gear-spec.json',
 'tools/webgpu/scenery.rs',
 'cloudflare/wrangler.jsonc','public/mark.svg','public/brand/globe.webp','public/brand/tokens.webp',
 'public/robots.txt','public/sitemap.xml','public/share/delta-manhattan.jpg','public/share/delta-manhattan-x.jpg',
 'public/fleet/credits.json','public/marks/credits.json','public/sound/sources.json',
 'public/models/GPL-2.0.txt','public/models/GPL-3.0.txt','public/models/amvlab-LICENSE.txt',
 'public/vendor/LICENSE','public/vendor/NOTICE','public/vendor/inter.woff2',
 'public/vendor/licenses.txt','public/vendor/geowatch-satellite.js',
])
// Runtime exteriors are public. Authoring formats, arbitrary files and loose
// archives are outside the web manifest even if placed inside public/.
export function webFile(path){
 return typeof path==='string' && !/[\r\n\0\\]|\.\./.test(path) && [
  /^public\/fleet\/(?:a\/[0-9a-f]{16}\.gltf|t\/[0-9a-f]{16}\.png|g\/[0-9a-f]{16}\.bin)$/,
  /^public\/marks\/[\w-]+\.webp$/,
  /^public\/materials\/(?:enamel\.png|pw1500g\.json|kits\/(?:[\w-]+\.webp|index\.json))$/,
  /^public\/mechanisms\/(?:[0-9a-f]{16}\.json|gear\/[\w-]+\.glb)$/,
  /^public\/models\/[\w-]+\.glb$/,
  /^public\/paint\/[\w-]+\/[\w.-]+\.webp$/,
  /^public\/(?:sky\/volume\.png|sound\/[\w-]+\.wav)$/,
  /^public\/data\/(?:coasts|landmarks|shore|night)\/\d{1,4}[-_]\d{1,4}\.(?:json|bin)$/,
  /^src\/(?:archive-fittings|fan-geometry|landing-gear-index)\.json$/,
 ].some(rule=>rule.test(path))
}
const paths=[
 /^\.github\/(?:workflows\/|ISSUE_TEMPLATE\/)?[\w-]+\.(?:md|ya?ml)$/,
 /^docs\/[\w-]+\.md$/,
 /^src\/(?:[\w-]+\/)*[\w-]+\.(?:css|js|glsl)$/,
 /^(?:server|cloudflare)\/[\w-]+\.mjs$/,
 /^tests\/[\w-]+\.test\.(?:mjs|py)$/,
 /^tools\/(?:community\/)?[\w-]+\.(?:mjs|sh|py)$/,
 /^public\/data\/(?:coasts|landmarks|shore|night)\/index\.json$/,
 /^public\/data\/(?:airlines|baw6rb|br-registry|catalog|conditions|dal1226|dal1420|dal2702|dal988|detail|ga-credits|kit-names|places|reference-credits|registry|rpa5753|tails|ual1558|ual441)\.json$/,
]
export function publicFile(path){
 return typeof path==='string' && !/[\r\n\0\\]/.test(path) && path!=='tools/llama-review.sh'
   && (exact.has(path)||paths.some(rule=>rule.test(path))||webFile(path))
}
