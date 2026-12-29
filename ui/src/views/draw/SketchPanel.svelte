<script lang="ts">
  /**
   * Z2: the free sketch. Tools above the canvas, the chosen element (or pattern, or copy) at the
   * right, what is open or wrong in a box over the canvas with its fix, and "Aufs Blech" at the
   * bottom right: open while a size is missing or a pattern does not fit, locked while there is
   * no closed shape. Z4 "Nur Löcher" (6b): every closed shape is a hole, lines can be helper lines,
   * the reference point is shown and explained; "Weiter zum Schneiden" is open while it is missing.
   */
  import { tick } from 'svelte';
  import Button from '../../lib/components/Button.svelte';
  import Card from '../../lib/components/Card.svelte';
  import Icon from '../../lib/components/Icon.svelte';
  import NumberField from '../../lib/components/NumberField.svelte';
  import SwitchRow from '../../lib/components/SwitchRow.svelte';
  import ScrollArea from '../../lib/components/ScrollArea.svelte';
  import SketchCanvas from '../../lib/components/SketchCanvas.svelte';
  import AroundPanel from './AroundPanel.svelte';
  import CopyPanel from './CopyPanel.svelte';
  import CornerPanel from './CornerPanel.svelte';
  import DescribePanel from './DescribePanel.svelte';
  import PhoneLink from './PhoneLink.svelte';
  import ProposalPanel from './ProposalPanel.svelte';
  import DrawFoot from './DrawFoot.svelte';
  import PastNote from '../history/PastNote.svelte';
  import MirrorPanel from './MirrorPanel.svelte';
  import PatternPanel from './PatternPanel.svelte';
  import ScrewPanel from './ScrewPanel.svelte';
  import { assist } from '../../lib/assist/settings.svelte';
  import { describe as describing } from '../../lib/assist/describe.svelte';
  import { phone } from '../../lib/phone/phone.svelte';
  import { fmt, origin, past, placedNote, showPlaced, sketchOut } from '../../lib/cam/draw.svelte';
  import { onTable } from '../../lib/history/on-table.svelte';
  import { nav } from '../../lib/nav.svelte';
  import { notice, undoAction } from '../../lib/notice.svelte';
  import { keepParts, question, type Piece, type Question } from '../../lib/cam/keep';
  import { plate } from '../../lib/cam/plate.svelte';
  import { cam } from '../../lib/cam/wasm';
  import { tooClose } from '../../lib/cam/layout';
  import type { ImportedPart, Template } from '../../lib/cam/types';
  import { alike, between, entity, gap, legs, length, possible, radius, slope, sweep, type Con, type ConKind, type Ent, type GapKind, type Sketch } from '../../lib/sketch/model';
  import { check, cutSegments, expand, loops, markPoints, mirrorOf, patternOf, repeatable, WEB, type Finding } from '../../lib/sketch/pattern';
  import { patternLine } from '../../lib/sketch/pattern-text';
  import { distanceSide, elementKind, hasSize, looseEnds, openOrder } from '../../lib/sketch/hints';
  import { sketch, type SizeField, type SizeTap, type Tool } from '../../lib/sketch/sketch.svelte';
  import { aroundTarget } from '../../lib/sketch/around';
  import { mirrorable } from '../../lib/sketch/mirror';
  import { screwOf, tooSmall } from '../../lib/sketch/screw';
  import { silent } from '../../lib/sketch/trim';
  import { marksOn } from '../../lib/sketch/marks';
  import { enclosing, holePattern, looksLikeDiscs, reference } from '../../lib/sketch/holes';
  import { isHelp, point } from '../../lib/sketch/model';
  import { roundings } from '../../lib/sketch/contour';
  import { quiet } from '../../lib/sketch/quiet';
  import { places, slotMore, unchecked, type Size } from '../../lib/sketch/sizes';
  import { walk } from '../../lib/sketch/walk.svelte';
  import { dimming } from '../../lib/sketch/dimming.svelte';
  import { follows, nameOf, ownGauge } from '../../lib/sketch/measure';
  import SizeWalk from './SizeWalk.svelte';
  import DimSide from './DimSide.svelte';
  import DimHow from './DimHow.svelte';
  import { boxAround, hardCorners, canFree, placeIn, tangled } from '../../lib/sketch/free';
  import type { NextButton } from '../../lib/next-state';
  import { m } from '../../lib/i18n/i18n.svelte';
  import { hasLaser } from '../../lib/machine-limits';

  let { onopensheet }: { onopensheet: () => void } = $props();

  let canvas: SketchCanvas | undefined = $state();
  /** What the canvas expects next ("Startpunkt antippen · Raster 10 mm"), shown in the status row. */
  let hint = $state('');
  /** Saving asks first when it would overwrite a library entry. */
  let asking = $state<Question | null>(null);
  /** The size fields, to open one when its size is tapped on the canvas. */
  const fields = $state<Partial<Record<SizeField, NumberField>>>({});

  let cornerPanel: CornerPanel | undefined = $state();
  async function tapSize(tap: SizeTap) {
    if (tap.field === 'cut' && tap.corner !== undefined) {
      sketch.pickJoint(tap.corner);
      await tick();
      cornerPanel?.open();
      return;
    }
    // A corner is chosen already, its fields are open.
    if (tap.corner === undefined) sketch.pick(tap.ids);
    await tick();
    fields[tap.field]?.open();
  }

  /** A new start: saving no longer offers to overwrite the library entry. */
  function clear() {
    sketch.clear();
    origin.sketch = null;
  }

  const TOOLS: Tool[] = ['select', 'free', 'line', 'rect', 'circle', 'arc', 'path', 'dim', 'trim'];
  const t = $derived(m().draw.sketch);

  const ta = $derived(m().assist);
  /** The proposal from "Teil beschreiben" is on the canvas, the operator's sketch behind it as it was. */
  const proposal = $derived(describing.showing);
  const proposed = $derived.by(() => {
    if (!proposal || !plate.ready) return [];
    try {
      return cam.sketch(cutSegments(describing.preview.s)).parts;
    } catch {
      return [];
    }
  });
  /** The sketch does not show: a proposal or the code for the phone is in its place. */
  const masked = $derived(proposal || phone.open);
  /** The line that leads to "Teil beschreiben": what it is for, or what came of it meanwhile. */
  const entry = $derived(
    describing.phase === 'wait' ? ta.entryWaiting : describing.phase === 'question' ? ta.entryAsks : describing.phase === 'failed' || describing.phase === 'limit' ? ta.entryFailed : describing.proposal ? ta.entryReady : phone.waiting ? (phone.waiting.photo ? ta.phone.photoCame : ta.phone.textCame) : ta.entry,
  );
  function openDescribe() {
    describing.open = true;
    if (describing.proposal && describing.phase === 'write') describing.shown = true;
  }

  /** "Doch anders ▾" is open. */
  let other = $state(false);
  $effect(() => {
    void sketch.stroke;
    other = false;
  });

  function pickTool(tool: Tool) {
    // A number still being typed is taken along; one that does not go stays open.
    if (!dimming.part()) return;
    sketch.trial = null;
    sketch.stroke = null;
    sketch.tool = tool;
    // "Kürzen" and "Freihand" say at the right how it goes: nothing chosen stands in its place.
    if (tool === 'trim' || tool === 'free' || tool === 'dim') sketch.pick([]);
  }

  /** A number being typed goes first, then the step before it. */
  const undo = () => (dimming.typed ? dimming.wipe() : sketch.undo());

  type Made = { result: ReturnType<typeof cam.sketch> } | { error: string } | null;
  let lastMade: Made = null;
  // Copies of patterns go to the CAM core as contours of their own, left-out ones not at all.
  // While a point is dragged the last result stands: the part is made again when it is let go.
  const made = $derived.by((): Made => {
    if (sketch.dragging) return lastMade;
    if (!plate.ready || sketch.s.ents.length === 0) return (lastMade = null);
    try {
      // A change being tried shows what it would give.
      return (lastMade = { result: cam.sketch(cutSegments(sketch.draft?.s ?? sketch.s)) });
    } catch (e) {
      return (lastMade = { error: e instanceof Error ? e.message : String(e) });
    }
  });
  const result = $derived(made && 'result' in made ? made.result : null);
  const why = $derived(made && 'error' in made ? made.error : null);
  /** "Nur Löcher": a hole pattern for a part on the table (6b). */
  const holes = $derived(!!sketch.s.holes);
  const th = $derived(t.holes);
  /** The longer explanations, folded on a low screen. */
  let more = $state(false);
  const placeholder = $derived(holes ? th.defaultName : t.defaultName);
  const name = $derived((sketchOut.name || placeholder).trim());
  const ref = $derived(reference(sketch.s));
  const pattern = $derived(holes && result ? holePattern(name, $state.snapshot(sketch.s) as Sketch, result.parts, ref) : null);
  /** "Nur Löcher" with an outline drawn around holes: it would be cut out as one more hole. */
  const around = $derived(holes ? enclosing(sketch.s) : []);

  /** Least material between holes and to the edge: 5 mm, at least the sheet thickness. */
  const web = $derived(Math.max(WEB, plate.thickness));
  let lastFindings: Finding[] = [];
  /** Copies that do not fit (checked when a drag ends, not on every move); the open pattern shows its own in the panel. */
  const findings = $derived(sketch.dragging ? lastFindings : (lastFindings = check(sketch.s, web)));
  let lastTangled = false;
  /** A free contour that crosses itself or a hole, checked when a drag ends. */
  const crossing = $derived(sketch.dragging ? lastTangled : (lastTangled = !findings.length && tangled(sketch.s)));
  function showContour() {
    sketch.tool = 'select';
    sketch.pick(sketch.s.ents.filter((e) => e.kind === 'path').map((e) => e.id).slice(0, 1));
  }
  /** Open elements, the one to point at first in front. */
  const order = $derived(openOrder(sketch.s, sketch.free));
  /** The open element the note and the "? mm" point at: the chosen one if it is open, else the first. */
  const target = $derived(sketch.sel.length === 1 && order.includes(sketch.sel[0]!) ? sketch.sel[0]! : (order[0] ?? null));
  const targetEnt = $derived(target === null ? undefined : entity(sketch.s, target));
  /** Loose ends of what is drawn. */
  const loose = $derived.by(() => {
    // A half is closed by its mirrored one: counted with it, but only what was drawn can be shown.
    const all = looseEnds(sketch.s.pats.length ? expand(sketch.s, false).s : sketch.s);
    return { pts: all.pts.filter((id) => sketch.s.pts.some((p) => p.id === id)), ents: all.ents.filter((id) => entity(sketch.s, id)) };
  });
  /** Two loose ends of one half: its counterpart would close it. */
  const half = $derived(!holes && loose.pts.length === 2 && !!mirrorable(sketch.s, loose.ents)?.half);
  /** Those that matter: the CAM core finds no closed shape, or only the holes in the half drawn so far. */
  const ends = $derived(why || half ? loose : null);
  /** Separate shapes in "Teil mit Umriss": asked once whether holes were meant. */
  const discs = $derived(!!result && !half && sketch.tool !== 'trim' && !(sketch.tool === 'dim' && dimming.active) && looksLikeDiscs(sketch.s, result.parts));

  $effect(() => {
    void sketch.s;
    asking = null;
  });

  /** Selects the next open element, with its field in view. */
  function showFree() {
    const at = sketch.sel.length === 1 ? order.indexOf(sketch.sel[0]!) : -1;
    const next = order[(at + 1) % order.length];
    if (next === undefined) return;
    sketch.tool = 'select';
    sketch.pick([next]);
  }

  function showEnds() {
    if (!ends?.ents.length) return;
    sketch.tool = 'select';
    sketch.setMulti(ends.ents.length > 1);
    sketch.pick(ends.ents);
  }

  /** Sizes from a photo, neither typed nor confirmed since. */
  const photo = $derived(sketch.dragging ? [] : unchecked(sketch.s));
  /** That of the chosen elements for this field; a size held equal is everybody's. */
  function fromPhoto(field: SizeField): Size | undefined {
    const own = field === 'length' || field === 'diameter' || field === 'radius';
    return photo.find((z) => z.field === field && (own ? alike(sketch.s, sketch.sel[0]!).includes(z.ids[0]!) : z.ids.length === sketch.sel.length && z.ids.every((id) => sketch.sel.includes(id))));
  }

  /** It came from the history, off another sheet than the one set. */
  const wrongSheet = $derived(onTable.differs(past.want));
  /** "Aufs Blech" (rule 1): locked without a closed shape, open while a pattern or a size is open. */
  const next = $derived.by((): NextButton => {
    if (!plate.ready) return { state: 'locked', why: m().cut.blocker.loading };
    if (!sketch.s.ents.length) return { state: 'locked', why: t.lockEmpty };
    if (crossing) return { state: 'open', why: t.contour.crossedShort };
    if (!result || half) return ends?.pts.length ? { state: 'open', why: t.endsShow(ends.pts.length) } : { state: 'locked', why: t.lockOpen };
    if (findings.length) return { state: 'open', why: t.pattern.check };
    // A missing reference is one more open thing: named with the sizes.
    if (sketch.open > 0) return { state: 'open', why: holes && !ref ? th.openAndRef(sketch.open) : t.openShort(sketch.open) };
    if (holes && around.length) return { state: 'open', why: th.aroundOpen };
    if (holes && !ref) return { state: 'open', why: th.refOpen };
    if (wrongSheet) return { state: 'open', why: wrongSheet };
    return { state: 'ready', why: photo.length ? m().photo.only(photo.length) : null };
  });

  function onnext() {
    if (next.state === 'ready' || next.why === wrongSheet) {
      if (holes) toCut();
      else add();
    } else if (crossing) showContour();
    else if (!result || half) showEnds();
    else if (findings[0]) sketch.openPattern(findings[0].pat);
    else if (sketch.open > 0) {
      if (!walk.start('ask')) showFree();
    }
    else if (holes && around.length) showAround();
    else if (holes && !ref && !sketch.refFor) sketch.pickRef();
  }

  /** The outline that would be cut out, chosen so it shows. */
  function showAround() {
    const ids = around.flatMap((a) => a.ents);
    sketch.tool = 'select';
    sketch.setMulti(ids.length > 1);
    sketch.pick(ids);
  }

  /** "Als Hilfslinien": the outline's lines keep their sizes and are not cut (undo in the notice). */
  function aroundAsHelp() {
    if (!sketch.asHelp(around.flatMap((a) => (a.lines ? a.ents : [])))) return;
    notice.show(th.madeHelp, undoAction(() => sketch.undo()));
  }

  /** "Weiter zum Schneiden": the hole pattern becomes the job of Schneiden, which opens. */
  function toCut() {
    if (!pattern) return;
    plate.setHoles({ ...pattern, sketch: drawn().sketch });
    notice.show(th.inCut(pattern.name));
    onopensheet();
  }

  const sel = $derived(sketch.sel.map((id) => entity(sketch.s, id)).filter((e): e is Ent => !!e));
  const one = $derived(sel.length === 1 ? sel[0] : undefined);
  /** Two lines: the angle between them, at their corner when they meet. */
  const pair = $derived.by(() => {
    const [e, f] = sel;
    if (sel.length !== 2 || e?.kind !== 'line' || f?.kind !== 'line') return null;
    const [p, , r] = legs(e, f);
    return { e, f, corner: p === r, ...between(sketch.s, e, f) };
  });
  /** Two elements: the distance between them, where there is one. */
  const dist = $derived.by(() => {
    const [e, f] = sel;
    const g = sel.length === 2 && e && f ? gap(sketch.s, e, f) : null;
    return g && e && f ? { e, f, ...g } : null;
  });
  /** The straight side of a slot, or its two rounds: asked for as the whole slot. */
  const slot = $derived(one || dist ? slotMore(sketch.s, sketch.sel) : 0);
  /** What a distance condition measures, by the kinds of its elements. */
  function gapName(c: Con): string {
    const e = entity(sketch.s, c.e);
    const f = 'f' in c ? entity(sketch.s, c.f) : undefined;
    const lines = (e?.kind === 'line' ? 1 : 0) + (f?.kind === 'line' ? 1 : 0);
    const kind: GapKind = lines === 0 ? 'centres' : lines === 1 ? 'centre-line' : 'lines';
    return t.gap[kind];
  }
  /** Two lines meeting at a corner can only be parallel by folding onto each other: not offered. */
  const can = $derived(possible(sketch.s, sketch.sel).filter((k) => !(k === 'parallel' && pair?.corner)));
  /** A free contour: its box, and the chosen corner with its place measured from it. */
  const contour = $derived.by(() => {
    const e = sketch.contour;
    if (!e) return null;
    const box = boxAround(sketch.s, e);
    const pt = sketch.corner;
    if (pt === null) return { e, box, corner: null };
    const i = e.v.indexOf(pt);
    const p = point(sketch.s, pt);
    const before = (i + e.v.length - 1) % e.v.length;
    const fits = roundings((id) => point(sketch.s, id), e)[i]!.r;
    return { e, box, corner: { r: e.r[i]!, fits, x: p.x - box.minX, y: p.y - box.minY, bowed: !!e.b[i] || !!e.b[before] } };
  });
  /** Whether "Ecken weich runden" would change the chosen contour. */
  const softens = $derived.by(() => {
    const e = sketch.contour;
    return !!e && sketch.corner === null && hardCorners(sketch.s, e).length > 0;
  });
  /** One shape inside a free contour: placed by its middle, there are no lines to measure from. */
  const placed = $derived(one && !isHelp(one) ? placeIn(sketch.s, one.id) : null);
  const freeable = $derived(sel.length > 0 && sel.length <= 50 && canFree(sketch.s, sketch.sel));
  /** Many sizes and nothing chosen: an element of the outline that carries them, if it could be a free contour. */
  const whole = $derived.by(() => {
    if (sel.length || sketch.dragging || !quiet(sketch.s)) return null;
    const longest = loops(sketch.s).filter((l) => l.closed).sort((a, b) => b.ents.length - a.ents.length)[0];
    const id = longest?.ents[0]!.id;
    return longest && longest.ents.length > 8 && canFree(sketch.s, [id!]) ? id! : null;
  });
  const rounds = $derived(sel.length > 0 && sel.every((e) => e.kind !== 'line'));

  const conName = (k: ConKind): string => (k === 'equal' ? (rounds ? t.con.equalSize : t.con.equalLength) : t.con[k]);

  /** Conditions on the selected elements. */
  const onSel = $derived(sketch.s.cons.filter((c) => sketch.sel.includes(c.e) || ('f' in c && sketch.sel.includes(c.f))));
  /** Those not already shown as a pressed button. */
  /** With two elements chosen, only what is between them; the single-line ones show when one is chosen. */
  const listed = $derived(onSel.filter((c) => !silent(sketch.s, c) && !(can.includes(c.kind) && covered(c)) && (sel.length < 2 || ('f' in c && covered(c)))));
  const covered = (c: Con) => sketch.sel.includes(c.e) && (!('f' in c) || sketch.sel.includes(c.f));

  function describe(c: Con): string {
    const more = c.kind === 'length' ? slotMore(sketch.s, [c.e]) : c.kind === 'distance' ? slotMore(sketch.s, [c.e, c.f]) : 0;
    if (more && 'value' in c) return t.distanceIs(t.walk.name.slotLong, fmt(c.value + more));
    if (c.kind === 'length') return t.lengthIs(fmt(c.value));
    if (c.kind === 'radius') {
      const e = entity(sketch.s, c.e);
      return e?.kind === 'circle' ? t.diameterIs(fmt(c.value * 2)) : t.radiusIs(fmt(c.value));
    }
    if (c.kind === 'angle') return entity(sketch.s, c.e)?.kind === 'arc' ? t.sweepIs(fmt(c.value)) : t.slopeIs(fmt(c.value));
    if (c.kind === 'between') return t.betweenIs(fmt(c.outer ? 180 - c.value : c.value));
    if (c.kind === 'span') return t.distanceIs(`${t.dim.name[nameOf(sketch.s, c)]}${t.dim.along[c.dir]}`, fmt(c.value));
    if (c.kind === 'distance') {
      const side = distanceSide(sketch.s, c);
      return side ? t.distanceFrom(side, fmt(c.value)) : t.distanceIs(gapName(c), fmt(c.value));
    }
    return conName(c.kind);
  }

  const has = (k: ConKind) => !!sketch.find(k);
  /** A size field not set yet looks open ("antippen und eingeben"). */
  // A helper line needs no length of its own: its field shows the drawn length, not a question.
  const ask = (e: Ent) => (hasSize(sketch.s, e) || isHelp(e) || settled ? null : t.askSize);
  /** The size of the one chosen element follows from others already: there is nothing to ask. */
  const settled = $derived.by(() => {
    if (!one || sketch.dragging || sketch.s.rough || hasSize(sketch.s, one)) return false;
    const s = $state.snapshot(sketch.s) as Sketch;
    const g = ownGauge(s, one.id);
    return !!g && follows(s, g) !== null;
  });

  /** What the side panel shows: a tapped copy, a pattern's settings, the chosen elements, or help. */
  const copyPat = $derived(sketch.copy ? sketch.s.pats.find((p) => p.id === sketch.copy?.pat) : undefined);
  const openPat = $derived(sketch.s.pats.find((p) => p.id === sketch.panel));
  /** The chosen elements as a template for "Wiederholen", or the pattern they already are the template of. */
  const template = $derived(repeatable(sketch.s, sketch.sel));
  const ofPattern = $derived.by(() => {
    const p = sel.length ? patternOf(sketch.s, sel[0]!.id) : undefined;
    return p?.kind === 'mirror' ? undefined : p;
  });
  /** The mirror the chosen elements belong to already, or whether they can be mirrored. */
  const mirrored = $derived(sel.length ? mirrorOf(sketch.s, sel[0]!.id) : undefined);
  const canMirror = $derived(sel.length > 0 && !!mirrorable(sketch.s, sketch.sel));
  const allRound = $derived(sel.length ? aroundTarget(sketch.s, sketch.sel) : null);
  const title = $derived(
    contour?.corner ? t.contour.corner : one ? t.element[elementKind(sketch.s, one)] : sel.length === 0 ? t.titleNone : sel.length === 2 ? t.titleTwo : t.titleMany(sel.length),
  );
  /** The note over the canvas: an open outline first, then a pattern that does not fit, then open sizes. */
  const note = $derived.by(() => {
    if (sketch.trial) return null;
    // The line above the drawing belongs to the tool (22a, 8); what is open says the main button.
    if (sketch.tool === 'dim' || dimming.active) return null;
    if (crossing) return { kind: 'crossing' as const };
    // In the middle of trimming ends are loose for a moment.
    if (sketch.tool === 'trim' && (why || half)) return null;
    if (why || half) return { kind: half ? ('half' as const) : ('closed' as const) };
    const f = findings.find((x) => x.pat !== sketch.panel);
    if (f) return { kind: 'pattern' as const, f };
    if (sketch.open > 0 && targetEnt) return { kind: 'open' as const, beside: !holes && !sel.length && !openPat && !copyPat && sketch.joint === null && sketch.tool !== 'trim' };
    if (photo.length) return { kind: 'photo' as const };
    return null;
  });

  /** A made part with the holes in it that are only marked. */
  function templateOf(p: ImportedPart): Template {
    const marks = marksOn(p, markPoints(sketch.s));
    return { kind: 'custom', shape: p.shape, ...(marks.length ? { marks } : {}) };
  }

  /** What a part was drawn from goes along with it, so it can be changed again later. */
  const drawn = () => ({ kind: 'sketch' as const, sketch: $state.snapshot(sketch.s) as Sketch });

  const add = () => onTable.start(place, past.want);
  function place() {
    if (!result) return;
    const parts = result.parts;
    const source = drawn();
    // Parts closer than the room the lead-ins need are placed one by one instead of as drawn.
    const apart = parts.length > 1 && tooClose(parts, plate.clearance);
    if (apart) {
      let placed = 0;
      parts.forEach((p, i) => (placed += sketchOut.count - plate.add(templateOf(p), `${name} ${i + 1}`, sketchOut.count, 0, source)));
      const wanted = parts.length * sketchOut.count;
      showPlaced(`${placedNote(placed, wanted)} ${t.apart(fmt(plate.clearance))}`, placed === wanted, onopensheet);
      return;
    }
    const missing =
      parts.length === 1
        ? plate.add(templateOf(parts[0]!), name, sketchOut.count, 0, source)
        : plate.addGroup(
            parts.map((p, i) => ({ template: templateOf(p), name: `${name} ${i + 1}`, x: p.x, y: p.y })),
            sketchOut.count,
            source,
          );
    const text =
      parts.length === 1
        ? placedNote(sketchOut.count - missing, sketchOut.count)
        : placedNote(sketchOut.count - missing, sketchOut.count, 'set');
    showPlaced(text, missing === 0, onopensheet);
  }

  /**
   * What goes to the library: one part with the sketch it was made from (patterns included), or
   * several parts without it (one sketch cannot be split between them).
   */
  function pieces(): Piece[] {
    if (!result) return [];
    // A hole pattern as made (its holes around the reference), with its sketch: the library opens it again.
    if (holes) return pattern ? [{ name, template: { kind: 'custom', shape: $state.snapshot(pattern.shape) }, source: drawn() }] : [];
    if (result.parts.length !== 1) return result.parts.map((p, i) => ({ name: `${name} ${i + 1}`, template: templateOf($state.snapshot(p)) }));
    return [{ name, template: templateOf($state.snapshot(result.parts[0]!)), source: drawn() }];
  }

  /** Saving waits for a pattern that does not fit: the panel opens on it with the reason. */
  function keep() {
    const f = findings[0];
    if (f) {
      sketch.openPattern(f.pat);
      notice.show(t.pattern.keepFirst(f.out.length ? t.pattern.out(f.out.length) : t.pattern.tight(f.tight.length)), null, 'warn');
      return;
    }
    const ps = pieces();
    if (!ps.length) return;
    asking = question(ps, origin.sketch?.id ?? null);
    if (!asking) save('replace');
  }

  /** Saves after the answer: overwrite what was asked about, or save a new part. */
  function save(how: 'replace' | 'new' | null) {
    if (!how) {
      asking = null;
      return;
    }
    const r = keepParts(pieces(), asking, how);
    asking = null;
    notice.show(r.text, null, r.ok ? 'info' : 'warn');
    if (!r.item) return;
    origin.sketch = { id: r.item.id, name: r.item.name };
    sketchOut.name = r.item.name;
  }

  function key(e: KeyboardEvent) {
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.closest('[role="dialog"]'))) return;
    // What does not show stays as it is.
    if (masked) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && sketch.sel.length) {
      e.preventDefault();
      sketch.removeSelected();
    } else if (e.ctrlKey && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) sketch.redo();
      else undo();
    } else if (e.ctrlKey && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      sketch.redo();
    } else if (e.key === 'Escape') {
      sketch.lineFor = null;
      sketch.refFor = false;
      sketch.trial = null;
    }
  }
</script>

{#snippet fits(field: SizeField)}
  {@const z = fromPhoto(field)}
  {#if z}
    {@const n = field === 'diameter' || field === 'radius' ? places(sketch.s, z.ids[0]!) : 1}
    <Button onclick={() => sketch.confirm(z.key)}>{m().photo.fits(`${fmt(z.value)}${z.name === 'angle' ? '°' : ''}`)}</Button>
    {#if n > 1}<p class="hint">{field === 'diameter' ? m().photo.sameHoles(n) : m().photo.sameRounds(n)}</p>{/if}
  {/if}
{/snippet}

<!-- One more thing to do with what is chosen: a quiet line, not a button of its own weight. -->
{#snippet row(name: string, go: (() => void) | null, sub = '')}
  <button type="button" class="morerow" disabled={!go} onclick={() => go?.()}>
    <span><strong>{name}</strong>{#if sub}<small>{sub}</small>{/if}</span>{#if go}<span class="go" aria-hidden="true">›</span>{/if}
  </button>
{/snippet}

<!-- The next thing to do while sizes are open: the one blue button. -->
{#snippet enter()}
  {#if sketch.open > 0 && note?.kind === 'open'}<Button variant="primary" stacked why={t.walk.open(sketch.open)} onclick={() => walk.start('ask') || showFree()}>{t.walk.start}</Button>{/if}
{/snippet}

{#snippet behind()}
  {#if sketch.behind}<SwitchRow plain label={m().photo.behind} on={sketch.shows} onchange={(on) => (sketch.shows = on)} />{/if}
{/snippet}

{#snippet toDescribe()}
  {#if assist.usable}
    <button type="button" class="describe" onclick={openDescribe}>
      <span><strong>{ta.title}</strong><small role="status">{entry}</small></span><span class="on" aria-hidden="true">›</span>
    </button>
  {:else if !assist.available}
    <!-- The web demo: it says where the support is, and Einstellungen why. -->
    <button type="button" class="describe" onclick={() => (nav.settings = 'assist')}>
      <span><strong>{ta.title}</strong><small>{ta.away.entry}</small></span><span class="on" aria-hidden="true">›</span>
    </button>
  {/if}
{/snippet}

<svelte:window
  onkeydown={(e) => (other && e.key === 'Escape' ? (other = false) : key(e))}
  onpointerdown={(e) => {
    if (other && !(e.target as Element).closest('.note.read')) other = false;
  }}
/>

<div class="draw-grid side-foot sketch">
  <section class="board" aria-label={t.label}>
    <!-- The tools as a rail beside the drawing, symbol and name like the navigation: the drawing
         gets the height a bar above it would take, and nothing lies over it. -->
    <div class="rail" role="group" aria-label={t.toolLabel}>
      {#each TOOLS as tool (tool)}
        <button type="button" class="tool" disabled={masked} class:sel={sketch.tool === tool && !masked} aria-pressed={sketch.tool === tool} title={t.tool[tool]} onclick={() => pickTool(tool)}>
          <Icon name={tool} size={22} /><span>{t.tool[tool]}</span>
        </button>
      {/each}
      <span class="railgap"></span>
      <button type="button" class="tool" disabled={masked} class:sel={sketch.multi && !masked} role="switch" aria-checked={sketch.multi} aria-label={t.multi} title={t.multi} onclick={() => sketch.setMulti(!sketch.multi)}>
        <Icon name="multi" size={22} /><span aria-hidden="true">{t.multiShort}</span>
      </button>
    </div>
    <!-- What is open or wrong, in its own row above the drawing (never over it), its fix in the
         same box; with nothing to say, what the tool expects next. The row keeps its height. -->
    <div class="status">
    <div class="said">
    {#if proposal}
      <p class="hintline"><strong>{ta.proposal}</strong> · {ta.notYet}</p>
    {:else if phone.open}
      <p class="hintline">{ta.phone.title}</p>
    {:else if walk.at}
      <p class="hintline" role="status"><strong>{t.walk.at(walk.number, walk.total)}</strong> {t.walk.blue(t.walk.name[walk.at.name])}</p>
    {:else if sketch.stroke && sketch.tool === 'free'}
      {@const k = sketch.stroke}
      <!-- Read, not asked: another meaning is one tap away. -->
      <div class="note read" role="status">
        <p>{t.free.read} <strong>{t.free.as[k.reads[k.at]!.kind]}</strong></p>
        {#if k.reads.length > 1}
          <button type="button" class="act go" aria-haspopup="menu" aria-expanded={other} onclick={() => (other = !other)}>{t.free.other} <span aria-hidden="true">▾</span></button>
        {/if}
        {#if other}
          <div class="others" role="menu" aria-label={t.free.other}>
            {#each k.reads as r, i (r.kind)}
              <button type="button" role="menuitemradio" aria-checked={i === k.at} class:sel={i === k.at} onclick={() => ((other = false), sketch.readAs(i))}>{t.free.as[r.kind]}</button>
            {/each}
          </div>
        {/if}
      </div>
    {:else if dimming.moved}
      {@const o = dimming.moved}
      <div class="note half" role="status">
        <p>{t.dim.moved}</p>
        <button type="button" class="act go" onclick={() => (sketch.setLay(o.id, null, o.pat), (dimming.moved = null))}>{t.dim.back}</button>
      </div>
    {:else if note?.kind === 'crossing'}
      <div class="note warn" role="status"><p>{t.contour.crossed}</p></div>
    {:else if note?.kind === 'closed'}
      <div class="note warn" role="status">
        <p>{ends?.pts.length ? t.notClosed(ends.pts.length) : why}</p>
        {#if ends?.pts.length === 2}
          <Button onclick={() => sketch.closeGap(ends.pts[0]!, ends.pts[1]!)}>{t.closeLine}</Button>
        {/if}
        {#if ends?.ents.length}<Button variant="quiet" onclick={showEnds}>{t.showEnds}</Button>{/if}
      </div>
    {:else if note?.kind === 'half' && ends}
      <!-- Half a part drawn so far: a line closes it, or its mirrored half does. -->
      <div class="note half" role="status">
        <p>{t.endsOpen(2)}</p>
        <button type="button" class="act" onclick={() => sketch.closeGap(ends.pts[0]!, ends.pts[1]!)}><span class="long">{t.closeWith[0]}</span><span class="short">{t.closeWith[1]}</span></button>
        <button type="button" class="act go" onclick={() => sketch.mirror(ends.ents)}><span class="long">{t.mirrorHalf[0]}</span><span class="short">{t.mirrorHalf[1]}</span></button>
      </div>
    {:else if note?.kind === 'pattern'}
      {@const f = note.f}
      <button type="button" class="note warn" onclick={() => sketch.openPattern(f.pat)}>
        <span>{f.out.length ? t.pattern.out(f.out.length) : t.pattern.tight(f.tight.length)}</span>
        <span class="go">{t.pattern.check}</span>
      </button>
    {:else if note?.kind === 'open' && targetEnt && !note.beside}
      <button type="button" class="note ends" onclick={() => walk.start('ask') || showFree()}>
        <span><span class="dot" aria-hidden="true">●</span> {t.openAt(sketch.open)}</span>
        <span class="go">{t.walk.start}</span>
      </button>
    {:else if note?.kind === 'photo' && !sketch.sel.length && sketch.tool === 'select'}
      <button type="button" class="note ends" onclick={() => walk.start()}>
        <span><span class="dot" aria-hidden="true">●</span> {m().photo.sizes(photo.length)}</span>
        <span class="go">{m().photo.check}</span>
      </button>
    {:else if past.now && sketch.tool === 'select' && !sketch.sel.length}
      <PastNote />
    {:else}
      <p class="hintline">{hint}</p>
    {/if}
    </div>
      <!-- Symbols with their name as label and tooltip, at the right of the hint row. -->
      <span class="icons">
        <Button label={m().common.undo} disabled={(!sketch.canUndo && !dimming.typed) || masked} onclick={undo}><Icon name="undo" size={22} /></Button>
        <Button label={t.redo} disabled={!sketch.canRedo || masked} onclick={() => sketch.redo()}><Icon name="redo" size={22} /></Button>
        <Button label={t.fit} disabled={phone.open} onclick={() => canvas?.fit()}><Icon name="fit" size={22} /></Button>
      </span>
    </div>
    <div class="stage">
      {#if proposal}
        <SketchCanvas bind:this={canvas} store={describing.preview} readonly parts={proposed} seek={describing.seeking} />
      {:else}
      {#if around.length}
        <!-- "Nur Löcher" cuts every closed shape: an outline around the holes would cut the part out. -->
        <div class="discs" role="status">
          <p>{th.around}</p>
          {#if around.every((a) => a.lines)}<Button onclick={aroundAsHelp}>{th.aroundAsHelp}</Button>{/if}
          <Button variant="quiet" onclick={showAround}>{th.aroundShow}</Button>
        </div>
      {:else if discs}
        <!-- Separate shapes in "Teil mit Umriss": discs, or holes for a part on the table? -->
        <div class="discs" role="status">
          <p>{th.discs}</p>
          <Button onclick={() => sketch.setHoles(true)}>{th.holes}</Button>
          <Button variant="quiet" onclick={() => sketch.keepDiscs()}>{th.keepDiscs}</Button>
        </div>
      {/if}
      <SketchCanvas
        bind:this={canvas}
        bind:hint
        parts={result?.parts ?? []}
        {findings}
        ask={walk.at ? (walk.kind === 'ask' ? walk.at.ids : null) : targetEnt && !hasSize(sketch.s, targetEnt) && note?.kind === 'open' && !note.beside && sketch.tool !== 'free' ? [targetEnt.id] : null}
        asked={walk.at?.key ?? null}
        walking={!!walk.at}
        onsize={tapSize}
        onpattern={(id) => sketch.openPattern(id)}
      />
      {/if}
      {#if phone.open}<PhoneLink />{/if}
      {#if describing.large && describing.picture}
        <button type="button" class="photo" aria-label={ta.photo.small} onclick={() => (describing.large = false)}>
          <img src={describing.picture.url} alt={ta.photo.alt} draggable="false" />
        </button>
      {/if}
    </div>
  </section>

  <div class="side">
    {#if proposal && describing.phase !== 'write'}
      <DescribePanel />
    {:else if proposal}
      <ProposalPanel />
    {:else if sketch.trial?.kind === 'around'}
      <AroundPanel t={sketch.trial} />
    {:else if sketch.trial?.kind === 'screw'}
      <ScrewPanel t={sketch.trial} />
    {:else if walk.at}
      <SizeWalk />
    {:else if dimming.active}
      <DimSide {describe} />
    {:else}
    {#if copyPat && sketch.copy}
      <CopyPanel p={copyPat} index={sketch.copy.index} />
    {:else if openPat?.kind === 'mirror'}
      <MirrorPanel p={openPat} />
    {:else if openPat}
      <PatternPanel p={openPat} finding={findings.find((f) => f.pat === openPat.id)} {web} />
    {:else if sketch.joint !== null}
      <CornerPanel bind:this={cornerPanel} p={sketch.joint} />
    {:else if sketch.tool === 'trim' && sel.length === 0}
      <Card title={t.tool.trim}>
        <p class="hint">{t.trim.touch}</p>
        <p class="hint">{t.trim.sizes}</p>
      </Card>
    {:else if sketch.tool === 'dim'}
      <DimHow />
    {:else if sketch.tool === 'free' && sel.length === 0}
      <Card title={t.tool.free}>
        <p class="hint">{t.free.what}</p>
        <p class="hint">{t.free.kinds}</p>
        {@render enter()}
      </Card>
    {:else if assist.usable && describing.open && sel.length === 0}
      <DescribePanel />
    {:else}
      <Card title={holes && sel.length === 0 ? th.title : title}>
        {#if sel.length === 0 && holes}
          <ScrollArea>
            <!-- The reference first; on a low screen the rest waits behind "Mehr" (the canvas keeps its room). -->
            <div class="refrow">
              <span class="k">{th.ref}</span>
              <span class="v">{ref ? th.refName[ref.how] : th.refMissing}</span>
              <Button variant="quiet" onclick={() => sketch.pickRef()}>{sketch.refFor ? th.changing : th.change}</Button>
            </div>
            <!-- Only what is under way: a described part has an outline. -->
            {#if describing.proposal || describing.phase !== 'write'}{@render toDescribe()}{/if}
            <p class="hint">{!ref ? th.noRefWhat : hasLaser() ? th.refWhat : th.refWhatTorch}</p>
            <div class="extra" class:open={more}>
              <p class="hint">{th.what}</p>
              <p class="hint">{th.helpWhat}</p>
            </div>
            <span class="moretoggle"><Button variant="quiet" onclick={() => (more = !more)}>{more ? th.less : th.more}</Button></span>
            {#if result?.warnings.length && !half}
              <ul class="draw-warnings">{#each result.warnings as w (w)}<li>{w}</li>{/each}</ul>
            {/if}
          </ScrollArea>
          {#if sketch.s.ents.length}<Button variant="quiet" onclick={clear}>{t.clearAll}</Button>{/if}
        {:else if sel.length === 0}
          <ScrollArea>
            {#if whole}
              <p class="hint">{t.contour.many}</p>
              <Button onclick={() => sketch.makeContour([whole])}>{t.contour.make}</Button>
              <p class="hint">{t.contour.makeHint}</p>
            {:else}
              <p class="hint">{t.help}</p>
            {/if}
            {@render enter()}
            {@render behind()}
            {@render toDescribe()}
            {#if result?.warnings.length && !half}
              <ul class="draw-warnings">{#each result.warnings as w (w)}<li>{w}</li>{/each}</ul>
            {/if}
          </ScrollArea>
          {#if sketch.s.ents.length}<Button variant="quiet" onclick={clear}>{t.clearAll}</Button>{/if}
        {:else}
          <ScrollArea>
            {#if one?.kind === 'line' && (holes || isHelp(one))}
              <!-- "Nur Löcher": a line can carry sizes only (6b); one made so before stays one. -->
              <!-- A switch: its state stays in view, a tap turns it back into a cut line. -->
              <button type="button" class="helpsw" class:on={isHelp(one)} role="switch" aria-checked={isHelp(one)} onclick={() => sketch.toggleHelp(one.id)}>
                <span class="box" aria-hidden="true">{isHelp(one) ? '✓' : ''}</span>{th.asHelp}
              </button>
              {#if isHelp(one)}<p class="hint">{th.isHelp}</p>{/if}
            {/if}
            {#if one?.kind === 'line'}
              <NumberField bind:this={fields.length} label={slot ? t.walk.name.slotLong : t.length} ask={ask(one)} about={!!fromPhoto('length')} value={length(sketch.s, one) + slot} min={slot + 0.1} max={5000} onchange={(v) => sketch.setSize(one.id, 'length', v - slot)} />
              {@render fits('length')}
              <NumberField bind:this={fields.slope} label={t.slope} unit="°" about={!!fromPhoto('slope')} value={slope(sketch.s, one).value} min={0} max={90} onchange={(v) => sketch.setAngle(one.id, undefined, v)} />
              {@render fits('slope')}
            {:else if one?.kind === 'circle'}
              <NumberField bind:this={fields.diameter} label={t.diameter} ask={ask(one)} about={!!fromPhoto('diameter')} value={radius(sketch.s, one) * 2} min={0.2} max={5000} onchange={(v) => sketch.setSize(one.id, 'radius', v / 2)} />
              {@render fits('diameter')}
              {#if !holes && (one.mark || tooSmall(one.r * 2, plate.thickness))}
                <SwitchRow label={t.screw.mark} hint={one.mark ? t.screw.markHint : t.screw.small(fmt(plate.thickness))} on={!!one.mark} onchange={(on) => sketch.setMark(one.id, on)} />
              {/if}
            {:else if one?.kind === 'arc'}
              <NumberField bind:this={fields.radius} label={t.radius} ask={ask(one)} about={!!fromPhoto('radius')} value={radius(sketch.s, one)} min={0.1} max={2500} onchange={(v) => sketch.setSize(one.id, 'radius', v)} />
              {@render fits('radius')}
              <NumberField bind:this={fields.sweep} label={t.sweep} unit="°" value={sweep(sketch.s, one) / (Math.PI / 180)} min={1} max={359} about={!!fromPhoto('sweep')} onchange={(v) => sketch.setAngle(one.id, undefined, v)} />
              {@render fits('sweep')}
            {:else if pair}
              <NumberField
                bind:this={fields.between}
                label={pair.corner ? t.cornerAngle : t.angleBetween}
                unit="°"
                value={pair.value}
                min={0}
                max={180}
                about={!!fromPhoto('between')}
                onchange={(v) => sketch.setAngle(pair.e.id, pair.f.id, v)}
              />
              {@render fits('between')}
            {/if}
            {#if dist}
              <NumberField
                bind:this={fields.distance}
                label={slot ? t.walk.name.slotLong : t.gap[dist.kind]}
                value={dist.value + slot}
                min={dist.kind === 'centre-line' ? 0 : slot + 0.1}
                max={5000}
                about={!!fromPhoto('distance')}
                onchange={(v) => sketch.setDistance(dist.e.id, dist.f.id, v - slot)}
              />
              {@render fits('distance')}
            {/if}
            {#if contour?.corner}
              {@const c = contour.corner}
              {#if c.bowed}
                <p class="hint">{t.contour.bowed}</p>
              {:else}
                <!-- Off: the radius it had goes on as a set one, so nothing jumps. -->
                <SwitchRow label={t.contour.soft} hint={c.r === 'soft' ? t.contour.softNow(fmt(c.fits)) : t.contour.softHint} on={c.r === 'soft'} onchange={(on) => sketch.setCorner({ r: on ? 'soft' : Math.floor(c.fits * 10) / 10 })} />
                {#if c.r !== 'soft'}
                  <NumberField bind:this={fields.radius} label={t.radius} value={c.r} min={0} max={2500} onchange={(r) => sketch.setCorner({ r })} />
                  {#if c.fits < c.r - 0.05}<p class="hint">{t.contour.tight(fmt(c.fits))}</p>{/if}
                {/if}
              {/if}
              <NumberField bind:this={fields.left} label={t.contour.left} value={c.x} min={-5000} max={5000} onchange={(v) => sketch.setCorner({ x: contour.box.minX + v })} />
              <NumberField bind:this={fields.bottom} label={t.contour.bottom} value={c.y} min={-5000} max={5000} onchange={(v) => sketch.setCorner({ y: contour.box.minY + v })} />
              <p class="hint">{t.contour.cornerHint}</p>
            {:else if contour}
              <NumberField bind:this={fields.width} label={t.contour.width} about={!!contour.e.from} value={contour.box.maxX - contour.box.minX} min={1} max={5000} onchange={(w) => sketch.setExtent({ w })} />
              <NumberField bind:this={fields.height} label={t.contour.height} about={!!contour.e.from} value={contour.box.maxY - contour.box.minY} min={1} max={5000} onchange={(h) => sketch.setExtent({ h })} />
              {@render fits('width')}
              <p class="hint">{t.contour.sizeHint}</p>
              {#if softens}
                <Button onclick={() => sketch.soften()}>{t.contour.soften}</Button>
                <p class="hint">{t.contour.softenHint}</p>
              {/if}
              {#if sketch.spot}<Button onclick={() => sketch.splitSide()}>{t.contour.add}</Button>{/if}
              <p class="hint">{t.contour.hint}</p>
            {:else if placed}
              <NumberField bind:this={fields.left} label={t.contour.midLeft} value={placed.x} min={-5000} max={5000} onchange={(x) => sketch.setPlace(one!.id, { x })} />
              <NumberField bind:this={fields.bottom} label={t.contour.midBottom} value={placed.y} min={-5000} max={5000} onchange={(y) => sketch.setPlace(one!.id, { y })} />
            {/if}
            {#if can.length}
              <h3>{t.conditions}</h3>
              <div class="conds">
                {#each can as k (k)}
                  <button type="button" class="cond" class:on={has(k)} aria-pressed={has(k)} onclick={() => sketch.toggle(k)}>{conName(k)}{has(k) ? ' ✓' : ''}</button>
                {/each}
              </div>
            {/if}
            {#if sketch.message === 'conflict'}<p class="draw-why" role="status">{t.conflict}</p>{/if}
            {#if listed.length}
              <ul class="list" aria-label={t.setList}>
                {#each listed as c (c.id)}
                  <li>
                    <span>{describe(c)}</span>
                    <button type="button" class="x" aria-label={t.releaseLabel(describe(c))} onclick={() => sketch.removeCon(c.id)}>{'value' in c ? t.release : t.releaseCon}</button>
                  </li>
                {/each}
              </ul>
            {/if}
            {#if ofPattern}
              <h3>{t.pattern.label}</h3>
              <button type="button" class="pline" onclick={() => sketch.openPattern(ofPattern.id)}>
                <span>{patternLine(sketch.s, ofPattern)}</span>
                <span class="edit">{t.pattern.edit}</span>
              </button>
            {/if}
            <div class="more">
              {#if one?.kind === 'circle'}{@render row(t.screw.open, () => sketch.tryScrew(one.id, screwOf(one.r * 2) ?? { use: 'through', m: null }))}{/if}
              {#if mirrored}{@render row(t.mirror.title, () => sketch.openPattern(mirrored.id))}
              {:else if canMirror}{@render row(t.mirror.make, () => sketch.mirror())}{/if}
              {#if allRound === 'open'}{@render row(t.around.title, null, t.around.closeFirst)}
              {:else if allRound}{@render row(t.around.title, () => sketch.tryAround(allRound))}{/if}
              {#if template && !ofPattern}{@render row(t.pattern.repeat, () => sketch.repeat('row'))}{/if}
              {#if freeable}{@render row(t.contour.make, () => sketch.makeContour(), t.contour.makeHint)}{/if}
            </div>
            {@render behind()}
          </ScrollArea>
          <!-- Pinned below the part that scrolls: always in reach. -->
          <Button variant="quiet" disabled={!!contour?.corner && contour.e.v.length <= 3} onclick={() => sketch.removeSelected()}>{contour?.corner ? t.contour.remove : sel.length === 1 ? t.deleteOne : t.deleteMany}</Button>
        {/if}
      </Card>
    {/if}
    <!-- Name, library and the main button at the foot of this column, as in Text and DXF. -->
    <DrawFoot
      bind:name={sketchOut.name}
      {placeholder}
      count={sketchOut.count}
      oncount={(v) => (sketchOut.count = v)}
      nocount={holes}
      label={holes ? th.toCut : undefined}
      canKeep={!crossing && (holes ? !!pattern : !!result)}
      onkeep={keep}
      {asking}
      many={!holes && (result?.parts.length ?? 0) > 1}
      onanswer={save}
      {next}
      warns={next.state === 'open' && next.why === wrongSheet}
      {onnext}
    />
    {/if}
  </div>


</div>

<style>
  .sketch {
    grid-template-columns: minmax(0, 1fr) var(--draw-side);
    overflow: hidden;
  }
  /* The rail at the left over both rows, the hint row and the drawing at its right. */
  .board {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    grid-template-rows: auto minmax(0, 1fr);
    gap: var(--space-2) var(--space-3);
    min-height: 0;
    min-width: 0;
  }
  .rail {
    grid-row: 1 / -1;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    /* No frame (Design-Konzept 12): the chosen tool is the one surface. */
    padding: 0;
    overflow-y: auto;
  }
  .tool {
    width: 64px;
    min-height: 56px;
    padding: 6px 0;
    border: 1px solid transparent;
    border-radius: var(--radius-m);
    background: transparent;
    color: var(--text-2);
    font: inherit;
    font-size: 11px;
    line-height: 1.1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    cursor: pointer;
    transition:
      background-color 150ms var(--ease-out),
      border-color 150ms var(--ease-out),
      color 150ms var(--ease-out);
  }
  /* Low: every tool still in view without scrolling. */
  @media (max-height: 820px) {
    .rail {
      gap: 2px;
    }
    .tool {
      min-height: 48px;
      padding: 2px 0;
    }
  }
  /* The chosen tool: a surface without a blue rim (12.2 rule 4). */
  .tool.sel {
    background: var(--chosen);
    border-color: transparent;
    color: var(--text);
    font-weight: 600;
  }
  .tool:disabled {
    opacity: var(--dim);
    cursor: default;
  }
  /* One quiet line below the help, no button of its own weight: drawing by hand comes first. */
  .describe {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    width: 100%;
    min-height: 64px;
    margin-top: var(--space-2);
    padding: var(--space-2) 0;
    background: none;
    border: none;
    border-top: 1px solid var(--border);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .describe strong {
    display: block;
    font-size: 15px;
    font-weight: 600;
  }
  .describe small {
    font-size: 13px;
    color: var(--text-muted);
  }
  .describe .on {
    font-weight: 700;
  }
  .hintline strong {
    color: var(--text);
  }
  .railgap {
    flex: 1;
    min-height: var(--space-2);
  }
  .said {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
  }
  .said > :global(*) {
    flex: 1;
    min-width: 0;
  }
  .box {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    border: 1.5px solid var(--text-muted);
    border-radius: 5px;
    font-size: 13px;
  }
  .helpsw {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    min-height: var(--touch);
    padding: 0 var(--space-3);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    cursor: pointer;
  }
  .helpsw.on .box {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--on-accent);
  }
  .icons {
    flex: none;
    display: flex;
    gap: var(--space-1);
  }
  .icons :global(.btn) {
    min-width: var(--touch);
    padding: 0;
  }
  @media (max-width: 1100px) {
    .sketch {
      --draw-side: 300px;
    }
  }
  /* Over the top of the canvas, amber: a question, not a fault. */
  .discs {
    position: absolute;
    top: var(--space-3);
    left: var(--space-3);
    right: var(--space-3);
    z-index: 1;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    padding: var(--space-1) var(--space-1) var(--space-1) var(--space-4);
    background: var(--surface);
    border: 1px solid var(--warn);
    border-radius: var(--radius-m);
  }
  .discs p {
    flex: 1 1 260px;
    margin: 0;
    color: var(--text);
    font-size: 15px;
    font-weight: 600;
  }
  .extra {
    display: flex;
    flex-direction: column;
    gap: inherit;
  }
  .moretoggle {
    display: none;
  }
  @media (max-height: 760px) {
    .extra:not(.open) {
      display: none;
    }
    .moretoggle {
      display: block;
    }
  }
  .refrow {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: var(--touch);
    padding-left: var(--space-3);
    background: var(--surface-2);
    border-radius: var(--radius-s);
  }
  .refrow .k {
    color: var(--text-muted);
    font-size: 14px;
  }
  .refrow .v {
    flex: 1;
    font-weight: 700;
    color: var(--laser);
  }
  .stage {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  /* The photo of a described part, large: the drawing lies under it as it was. */
  .stage .photo {
    position: absolute;
    inset: 0;
    z-index: 2;
    padding: 0;
    background: var(--bg);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    cursor: zoom-out;
  }
  .stage .photo img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
  .status {
    flex: none;
    /* Room for a box of two lines: the drawing below does not move when one comes. */
    min-height: 52px;
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
  }
  /* Two lines at most beside the symbols at the right; the row keeps its height. */
  .hintline {
    margin: 0;
    padding: 0 var(--space-2);
    color: var(--text-muted);
    font-size: 14px;
    line-height: 1.3;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  /* What is open or wrong; its fix sits in the same box. */
  .note {
    max-width: 100%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
    padding: var(--space-1) var(--space-1) var(--space-1) var(--space-4);
    min-height: var(--touch);
    background: var(--surface);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
    color: var(--text-2);
    font: inherit;
    font-size: 14px;
    text-align: left;
  }
  .note.ends {
    justify-content: space-between;
  }
  .note.warn {
    border-color: var(--warn);
  }
  button.note {
    cursor: pointer;
    padding-right: var(--space-4);
  }
  .note p {
    margin: 0;
  }
  .dot {
    color: var(--accent);
  }
  .go {
    color: var(--accent);
    font-weight: 600;
  }
  /* The card fills the column; inside it, a scrolling part and buttons pinned at the bottom. */
  .side {
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    overflow: hidden;
  }
  .side > :global(.card) {
    flex: 1 1 auto;
    min-height: 0;
  }
  h3 {
    margin: var(--space-1) 0 0;
    font-size: 13px;
    font-weight: 700;
    color: var(--text-muted);
  }
  .hint {
    margin: 0;
    color: var(--text-2);
    font-size: 14px;
    line-height: 1.4;
  }
  .conds {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
  }
  .cond {
    flex: 1;
    min-height: var(--touch);
    padding: 0 var(--space-3);
    background: var(--surface-2);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .cond.on {
    background: var(--accent-bg);
    border-color: var(--accent);
  }
  .more {
    display: flex;
    flex-direction: column;
  }
  .morerow {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: var(--touch);
    padding: var(--space-1) 0;
    background: none;
    border: none;
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .morerow strong {
    display: block;
    font-size: 15px;
    font-weight: 600;
  }
  .morerow small {
    display: block;
    font-size: 13px;
    line-height: 1.35;
    color: var(--text-muted);
  }
  .morerow:disabled {
    cursor: default;
  }
  .morerow:disabled strong {
    color: var(--text-muted);
  }
  .note.half {
    flex-wrap: nowrap;
    white-space: nowrap;
    padding-block: 0;
    padding-right: var(--space-2);
  }
  .note.half p {
    flex: 1;
  }
  .act {
    flex: none;
    min-height: var(--touch);
    padding: 0 var(--space-2);
    background: none;
    border: none;
    color: var(--text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
  .act.go {
    color: var(--accent);
  }
  .note.read {
    position: relative;
    justify-content: space-between;
    padding-block: 0;
    padding-right: var(--space-2);
  }
  .others {
    position: absolute;
    top: calc(100% + var(--space-1));
    right: 0;
    z-index: 5;
    display: flex;
    flex-direction: column;
    min-width: 240px;
    padding: 6px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-m);
    box-shadow: var(--shadow);
  }
  .others button {
    min-height: var(--touch);
    padding: 0 var(--space-3);
    background: none;
    border: none;
    border-radius: var(--radius-s);
    color: var(--text);
    font: inherit;
    text-align: left;
    cursor: pointer;
  }
  .others button.sel {
    background: var(--surface-2);
    font-weight: 700;
  }
  .note .act:focus-visible {
    outline-offset: -4px;
    border-radius: var(--radius-m);
  }
  .act .short {
    display: none;
  }
  @media (max-width: 1200px) {
    .act .long {
      display: none;
    }
    .act .short {
      display: inline;
    }
  }
  .pline {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-height: var(--touch);
    padding: 0 var(--space-3);
    background: var(--bg);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-m);
    color: var(--text);
    font: inherit;
    font-weight: 700;
    text-align: left;
    cursor: pointer;
  }
  .edit {
    flex: none;
    color: var(--text-muted);
    font-weight: 600;
    font-size: 14px;
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  .list li {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding-left: var(--space-3);
    background: var(--surface-2);
    border-radius: var(--radius-s);
    color: var(--text);
    font-size: 15px;
  }
  .x {
    min-height: var(--touch);
    min-width: var(--touch);
    padding: 0 var(--space-3);
    background: none;
    border: none;
    color: var(--text-2);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
  }
</style>
