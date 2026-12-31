// Three.js Mesh + GLTFLoader material. Pure, no map mutation.
// Classes are finishes. "rope" is textile only; load-bearing wire rope is steel.
function words(s = '') {
  // GLTFLoader strips periods and deduplicates nodes with a numeric suffix.
  return String(s || '').replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1 $2').toLowerCase()
    .replace(/[^a-z가-힣]+/g, ' ').trim();
}
const label = /label|decal|sticker|logo|name ?plate|rating ?plate|badg[e]|(?:^| )(?:[rh]?tag|plateid|spec plate|warn[a-z]*|markings?|lettering|letters|graphics?|digits?|text|print(?:ed)?|characters?|legend|pictogram|icon|serial|glyphs?|arrows?|symbols?|barcode|lcd|led strip|readout|meter face|dial face|notice|sign|photo crop|photo skin)(?: |$)|라벨|명판|표찰|로고|인쇄|경고|문자|스티커|데칼/;
const cast = /\b(?:cast|casting|darkcast|brightcast|castpaint|casto|castiron)\b|주철|주물|주조/;
const steel = /\b(?:steel|steelrope|mach|iron|stainless|inox|carbon steel|stl|gunmetal|gun metal)\b|강철|스틸|스테인리스|체결강/;
const zinc = /\b(?:zinc|zink|galv(?:anized|anised)?|zn|zincplate)\b|아연/;
const paint = /\b(?:paint|painted|enamel|lacquer|powder coat(?:ing|ed)?|powdercoat(?:ing|ed)?)\b|도장|페인트/;
const plastic = /\b(?:nylon(?:end)?|plast(?:ic)?|pvc|hdpe|polypropylene|polyethylene|polycarbonate|polymer|bakelite|abs|pom|acrylic|urethane|polyurethane|delrin)\b|플라스틱|나일론|수지/;
const rubber = /\b(?:rubber|neoprene|nbr|epdm|elastomer|rubberized|rubberised)\b|고무/;
const braided = /\b(?:polyester|dyneema|synthetic|kevlar|aramid|uhmwpe|hemp|nylon|fiber|fibre|textile|cotton|polypropylene)\b|합성|섬유|다이니마/;
const rope = /\b(?:rope|steelrope|ropes|cord|braid|braided|hawser|webbing|lanyard|sling)\b|로프|밧줄/;
const wireRope = /\b(?:wire rope|wire laid strands?|steel wire|steel rope|steelrope|steel cable|wire strand|galvanized rope|rope strand|wire lay|wire core|wire outer|rope outer|rope inner|wound steel|wire winding|laid wire)\b|강선|도금 로프|와이어 로프/;
const ropeMetal = /\b(?:rope|wire|cable|strand)\b|와이어|강선/;
const electric = /\b(?:electrical|pendant|battery|remote|power|control|controller|switch|motor|insulated|insulation|lead|mains|charger|external|signal|wiring|extension|ground|positive|negative|electric|supply|strain relief|socket|umbilical|brake cable)\b|전원|전선|배선|조작선|절연/;
const lead = /\b(?:redwire|cables?|wire|wiring|cord|leads?|hoses?|flex|conduit|wires|harness|pigtail|insulation)\b|케이블|전선|호스|배선|리드선/;
const hardware = /\b(?:bolts?|screws?|nuts?|rivets?|pins?|studs?|washers?|fasteners?|axle|shaft|steel|spindle|cog|pawl|ratchet|sprocket|gears?|spring|gear teeth|chain(?: link)?s?|roller bearings?|ferrule|thimble|wire mesh|mesh wire|clips?|latch|bracket|clamp|keeper)\b|볼트|너트|체인|강선|나사|기어|베어링/;
const structural = /\b(?:beams?|flange|frame|rack|crossmember|gusset|plate|support|strut|tines?|forks?|boom|upright|leg|mast|column|rails?|base|chassis|brace|girder|stiffener|foot|ribs?|bracket|carriage|platform|deck|drum|fender|housing|guard|cover|casing|body|motor|sheave|hook|sides?|lifting arm|handle bar|cylinder)\b|프레임|철판|기둥|몸체|커버|모터|받침대/;
const cablePart = /\b(?:clip|boot|plug|clamp|lug|tie|guide|terminal|port|gland|support|fitting|eye|roller|reel|spool|guard|drum|bed plate|spring|ring|fairlead|anchor|holder|recess|hook|socket|collar|cover|bracket|nut|lever|thimble|clip|box|housing|post|flange|pulley|sheave|spacer|crimp|coupler|bolt|plate|screw|connector|hole|clutch|shield|retainer)\b/;
const tyre = /\b(?:tyres?|tires?|tyre tread|wheel tread|grip|gasket|bellows|o ring|boots?|hose|grommet|seal|dust cap|v belt|drive belt|bumper pad)\b|벨트|타이어|패킹/;

export function classify(mesh, mat) {
  if (!mat || Array.isArray(mat)) return 'unknown';
  const m = words(mat.name);
  const n = words(mesh?.name);
  const both = m + ' ' + n;
  if (label.test(both) || /^(?:id|lab|nam|hlab|logo|sku|screen|qr|rating|dial mark)$/.test(m)) return 'label';
  if (mat.isMeshBasicMaterial || mat.isShaderMaterial || mat.emissiveMap ||
      (mat.emissive?.r || mat.emissive?.g || mat.emissive?.b) ||
      mat.alphaMap || mat.alphaTest > 0) return 'unknown';
  if (/\bglass\b|유리/.test(m) && !/recess|shadow/.test(m)) return 'glass';
  if (mat.transparent || mat.opacity < 0.999 || mat.transmission > 0) return 'unknown';

  const mt = mat.metalness, rgh = mat.roughness;
  // Three stores base colors in linear space. getHex() encodes to sRGB.
  const col = mat.color?.getHex?.();
  const r = col >> 16 & 255, g = col >> 8 & 255, b = col & 255;
  const max = Math.max(r, g, b), span = max - Math.min(r, g, b);
  const flat = col != null && !mat.map && !mat.vertexColors && !mat.metalnessMap && !mat.roughnessMap;
  const metal = flat && mt >= .43 && rgh <= .78 && span <= 50;
  const dark = flat && max < 103 && span <= 36 && mt <= .24;
  const hard = hardware.test(n), specialist = cablePart.test(n);
  if ((braided.test(both) && rope.test(both) && !wireRope.test(both) && !specialist &&
       !/hydraulic|hose|sleeve|nylon gland|insulat|coated|sheath|handle|grip|wire |belt|tire/.test(both) && !(mt > .28)) ||
      (/\bpet\b.*\binterlace\b/.test(m) && /\bwinding\b/.test(n)) ||
      /pearl polyester paired tracer|release cord ivory braid|release cord charcoal tracer/.test(m)) return 'rope';
  if (rubber.test(m)) return 'rubber';
  if (plastic.test(m)) return 'plastic';
  if (/\b(?:bronze|brass)\b|청동|황동/.test(m)) return 'bronze';
  if (/\b(?:chrome|chromium|chromed)\b|크롬/.test(m)) return 'chrome';
  if (/^wire rope drum (left|right)$/.test(m)) return 'steel';
  if ((m === 'strd' && n === 'rope wraps' && mt >= .34) ||
      (/\b(rope|wire|cable)\b/.test(m) && !specialist && mt >= .43 &&
       (wireRope.test(n) || /\b(rope wraps|continuous (rope|mm))\b/.test(n)))) return 'steel';
  if (wireRope.test(m) && !cablePart.test(m) && !/insulat|rubber/.test(m)) return 'steel';
  if (zinc.test(m) || /\bbolt plated\b|도금 체결강/.test(m)) return 'zinc';
  if (cast.test(m)) return 'cast';
  if (paint.test(m)) return 'paint';
  if (steel.test(m) || /\b(?:load chain|hand chain|chain link)\b/.test(m)) return 'steel';
  // Preserve unrecognized maps, alpha, and per-vertex appearance.
  if (!flat) return 'unknown';
  if (/\b(?:nylon|polyurethane|pu|redpu)\b/.test(m) && /wheel|tread|tyre|roller|tire|캐스터/.test(n)) return 'plastic';
  if (/\b(?:chain|machined|gun|nickel|gunmetal|carbon|pin|bolt|oxide)\b/.test(m) && metal) return 'steel';
  if (metal && zinc.test(n) && hard) return 'zinc';
  if (metal && (hard || (ropeMetal.test(m) && !specialist) ||
      (wireRope.test(n) && !specialist) || (steel.test(n) && !paint.test(n)))) return 'steel';
  if (dark && !hard && !specialist && !wireRope.test(both) &&
      (tyre.test(both) || (lead.test(n) && (electric.test(both) || lead.test(m))))) return 'rubber';
  if (flat && mt <= .2 && !specialist && !hard && lead.test(both) &&
      (/\binsulation\b|\binsulated\b|\bredwire\b|절연/.test(m) ||
       (electric.test(n) && lead.test(n) && /\b(?:red|black|blue|wire|cable)\b/.test(m)))) return 'rubber';
  if (/^(?:redc|yelc|bluc)$/.test(m) && /\b(?:power cable|positive supply)\b/.test(n) && mt <= .1) return 'rubber';
  if (/^pend$/.test(m) && /\bpendant (body|case|shell|back)\b/.test(n) && mt <= .12) return 'plastic';
  if (mt < .16 && rgh >= .22 && rgh <= .65 &&
      /\b(?:button|pushbutton|switch cap|joystick knob|remote shell|button cap)\b/.test(n) &&
      !hard && !/plate|recess|hole|base|ring|mount|bezel|rim|frame/.test(n)) return 'plastic';
  if (cast.test(n) && !hard && (metal || (span > 68 && mt <= .4))) return 'cast';
  if (span >= 62 && max >= 87 && mt <= .45 && rgh >= .2 && rgh <= .7 &&
      structural.test(n) && !lead.test(n) && !tyre.test(n) &&
      !/pendant|remote|knob|button|plastic|lever tip|sensor|lens|plug|beacon|signal|grip|light|lamp|insulat|connector|tab|dummy|screen/.test(n)) return 'paint';
  return 'unknown';
}
