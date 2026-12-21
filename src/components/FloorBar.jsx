import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Layers, Minus, Plus } from 'lucide-react';
import { FLOORS, blocks } from '../data/floors.js';

// Short floor label used in the headers: Ground floor → GF, the rest keep their code (1F, 2F, B1 …).
export const floorShort = (code) => (code === 'G' ? 'GF' : code);

// A compact drop-down. The width is the width of its longest option — no padding to fill a row.
export function ViewSelect({ value, options, onChange, label = 'View', className = '' }) {
  return (
    <select className={'floorSel ' + className} aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
  );
}

// Floors grouped by building. The ground floor is one map shared by every block; upper floors belong to one block.
const ORD = ['Ground', '1st', '2nd', '3rd'];
const levelName = (lv) => (lv === 0 ? 'Ground floor' : `${ORD[lv] || `${lv}th`} floor`);
function blockFloors(b) {
  const shared = FLOORS.find(([c]) => !blocks.some((k) => k.floors.includes(c)));          // the ground floor
  const own = b.floors.map((c, i) => [c, i + 1]);
  const lvl = (c) => { const n = FLOORS.find(([k]) => k === c)?.[1] || ''; const m = n.match(/(\d+)/); return m ? +m[1] : null; };
  return [...(shared ? [[shared[0], 0]] : []), ...own.map(([c, i]) => [c, lvl(c) ?? i])];
}
const shortBlock = (b) => (b.name || b.id).replace(/\s*block.*$/i, '').trim() || b.id;
const blockSub = (b) => (b.name || '').split(/\s[–-]\s/)[1] || '';

// The floor picker: a button showing "A · Ground floor"; it opens a list of the blocks, each with a + at its edge and
// how many floors it has; + opens that block's floors to pick from.
export function FloorPicker({ floor, setFloor, block = null }) {
  const ownBlock = blocks.find((b) => b.floors.includes(floor)) || blocks.find((b) => b.id === block);
  const [blk, setBlk] = useState(() => ownBlock?.id || blocks[0]?.id || null);
  useEffect(() => { if (ownBlock && ownBlock.id !== blk) setBlk(ownBlock.id); }, [ownBlock, blk]);
  const [open, setOpen] = useState(false), [exp, setExp] = useState(null);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', off); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', off); document.removeEventListener('keydown', esc); };
  }, [open]);
  if (!blocks.length) return null;
  const cur = blocks.find((b) => b.id === blk) || blocks[0];
  const curLevel = blockFloors(cur).find(([c]) => c === floor)?.[1] ?? 0;
  return (
    <div className="fPick" ref={ref}>
      <button type="button" className="fPickBtn" aria-haspopup="true" aria-expanded={open} aria-label={`Floor: ${shortBlock(cur)} block, ${levelName(curLevel)}. Change floor`}
        onClick={() => { setOpen((v) => !v); setExp(cur.id); }}>
        <Layers size={15} aria-hidden="true" /><b>{shortBlock(cur)}</b><span aria-hidden="true">·</span>{levelName(curLevel)}<ChevronDown size={15} className="fPickChev" aria-hidden="true" />
      </button>
      {open && (
        <div className="fPickPanel" role="menu">
          {blocks.map((b) => {
            const fl = blockFloors(b), on = exp === b.id;
            return (
              <div key={b.id} className={'fPickBlock' + (on ? ' open' : '')}>
                <button type="button" className="fPickRow" aria-expanded={on} onClick={() => setExp(on ? null : b.id)}>
                  <span className="fPickBadge">{shortBlock(b)}</span>
                  <span className="fPickName"><b>{shortBlock(b)} Block</b>{blockSub(b) && <small>{blockSub(b)}</small>}</span>
                  <span className="fPickCount">{fl.length} {fl.length === 1 ? 'floor' : 'floors'}</span>
                  <span className="fPickPlus" aria-hidden="true">{on ? <Minus size={14} /> : <Plus size={14} />}</span>
                </button>
                {on && (
                  <div className="fPickFloors">
                    {[...fl].reverse().map(([c, lv]) => (
                      <button key={c} type="button" role="menuitemradio" aria-checked={c === floor && b.id === cur.id}
                        className={c === floor && b.id === cur.id ? 'on' : ''}
                        onClick={() => { setBlk(b.id); setFloor(c, b.id); setOpen(false); }}>{levelName(lv)}</button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Top-left of the map: the floor picker and a small drop-down for the view
// (Follow / Tour / Top). While walking a route neither is shown here: the current
// floor and the view drop-down move into the header instead (see NavHeaderControls).
export default function FloorBar({ floor, setFloor, block = null, navigating = false, viewValue, viewOptions, onView, outdoor = false }) {
  if (navigating) return null;
  return (
    <div className="floorBar">
      {!outdoor && <FloorPicker floor={floor} setFloor={setFloor} block={block} />}
      {!outdoor && viewOptions && <ViewSelect label="Change view" value={viewValue} onChange={onView} options={viewOptions} />}
    </div>
  );
}

// Header strip shown while navigating: where you are now (GF) and where you are heading (→ 1F). The view is
// changed with the eye on the route box (phone) or the header buttons (desktop).
export function NavHeaderControls({ floor, destFloor }) {
  const name = FLOORS.find(([c]) => c === floor)?.[1] || floor;
  return (
    <div className="navHeadCtl">
      <span className="mFloorChip now" title={name} aria-label={`You are on ${name}`}>{floorShort(floor)}</span>
      {destFloor && destFloor !== floor && <span className="mFloorChip dest" aria-label={`Destination floor ${destFloor}`}>→ {floorShort(destFloor)}</span>}
    </div>
  );
}
