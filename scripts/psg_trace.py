# PSG Hospitals A-Block, ground floor: rooms, corridors, entrances and outdoor
# features traced from "Ground floor-Model.svg" (AutoCAD export, ~82 mm per SVG unit).
# Writes src/data/hospitalSeed.json and supabase/hospital_seed.sql.
# Coordinates below are SVG units (x right, y down). Map: 1 unit = 2.5 m.
import json, re, os, math

K = 0.082 / 2.5            # SVG unit -> map unit
CX, CY = 1150, 800         # SVG point that becomes the map origin

def mx(v): return round((v - CX) * K, 2)
def mz(v): return round((v - CY) * K, 2)
def ml(v): return round(v * K, 2)

# (x0, y0, x1, y1, name_en, category, door_side, door_pos)
# door_side is on the map: N = up the plan (smaller y), S = down, W = left, E = right.
R = [
  # ---------------- Emergency wing (north-west), rooms north of the corridor ----------------
  (108, 255, 169, 355, "Emergency Room 1", "emergency", "S", .5),
  (169, 255, 229, 355, "Emergency Toilet & Change Room", "restroom", "S", .5),
  (229, 255, 289, 295, "Emergency Stores", "service", "S", .5),
  (229, 295, 289, 355, "Emergency X-Ray", "emergency", "S", .5),
  (289, 255, 545, 355, "Patients Holding Area", "emergency", "S", .5),
  (545, 255, 589, 355, "Emergency Toilets", "restroom", "S", .5),
  (589, 255, 650, 305, "Emergency Consultation Room", "emergency", "E", .5),
  (589, 305, 650, 355, "Class Room (Emergency)", "services", "E", .5),
  (650, 255, 770, 355, "Emergency Waiting Area", "emergency", "S", .5),
  (770, 255, 830, 305, "Plaster Room", "emergency", "W", .5),
  (770, 305, 830, 355, "Orthopaedic Consultation Room", "emergency", "W", .5),
  (830, 255, 890, 355, "Rest Rooms (Emergency Wing)", "restroom", "S", .5),
  # rooms south of the corridor
  (108, 405, 169, 455, "Emergency Store", "service", "N", .5),
  (108, 455, 169, 505, "Emergency Room 2", "emergency", "E", .5),
  (169, 405, 408, 505, "Resuscitation", "emergency", "N", .5),
  (408, 405, 468, 505, "Emergency Waiting", "emergency", "N", .5),
  (468, 405, 529, 505, "Emergency Reception", "emergency", "N", .5),
  (529, 405, 589, 455, "Nurses Room", "service", "N", .5),
  (529, 455, 589, 505, "CMO Room", "services", "E", .5),
  (589, 405, 650, 455, "Consultation Room (Emergency)", "emergency", "E", .5),
  (589, 455, 650, 505, "Unit Chief Room", "services", "E", .5),
  (650, 405, 770, 505, "Waiting Area (Emergency)", "emergency", "N", .5),
  (770, 405, 830, 455, "Consultation Room (Casualty)", "emergency", "W", .5),
  (770, 455, 830, 505, "HOD Room (Emergency)", "services", "W", .5),
  (830, 405, 890, 505, "Blood Collection Lab (Male)", "diagnostics", "N", .5),

  # ---------------- Radiology wing (north-east) ----------------
  (978, 255, 1036, 355, "RSO Room", "services", "S", .5),
  (1036, 255, 1098, 310, "Radiology Store", "service", "S", .5),
  (1036, 310, 1098, 355, "Radiology Reception", "diagnostics", "S", .5),
  (1098, 255, 1159, 355, "Radiology Room", "diagnostics", "S", .5),
  (1159, 255, 1243, 355, "X-Ray (640 mA)", "diagnostics", "S", .3),
  (1243, 255, 1279, 355, "X-Ray (300 mA)", "diagnostics", "S", .5),
  (1279, 255, 1399, 355, "X-Ray (800 mA)", "diagnostics", "S", .3),
  (1399, 255, 1459, 320, "Ultrasound Room 1", "diagnostics", "S", .5),
  (1459, 255, 1519, 320, "Ultrasound Room 2", "diagnostics", "S", .5),
  (1399, 320, 1519, 355, "Ultrasound Waiting Area", "diagnostics", "S", .5),
  (1519, 255, 1579, 287, "Toilets (Radiology)", "restroom", "S", .5),
  (1519, 287, 1579, 355, "OBG Room", "opd", "S", .5),
  (1579, 255, 1640, 355, "Radiology Waiting Area", "diagnostics", "S", .5),
  (1640, 255, 1700, 355, "AHU Room", "service", "S", .5),
  (1700, 255, 1825, 355, "MRI Scan", "diagnostics", "S", .3),
  (978, 405, 1036, 505, "Blood Collection Lab (Female)", "diagnostics", "N", .5),
  (1036, 405, 1098, 505, "Waiting Area (Radiology)", "diagnostics", "N", .5),
  (1098, 405, 1220, 505, "CT Scan", "diagnostics", "N", .5),
  (1220, 405, 1279, 445, "Secretary Office", "services", "N", .5),
  (1220, 445, 1279, 505, "Radiology Office", "services", "W", .5),
  (1279, 405, 1399, 505, "Class Room (Radiology)", "services", "N", .5),
  (1399, 405, 1459, 505, "Ultrasound Room 3", "diagnostics", "N", .5),
  (1459, 405, 1519, 505, "Ultrasound Room 4", "diagnostics", "N", .5),
  (1519, 405, 1560, 505, "Mammography", "diagnostics", "N", .5),
  (1560, 405, 1640, 505, "Radiology Reporting Room", "service", "N", .5),
  (1640, 405, 1700, 505, "Scan Console Room", "service", "N", .5),
  (1700, 405, 1760, 505, "Scan Room", "diagnostics", "N", .5),

  # ---------------- Centre: toilets, power room ----------------
  # From the wall maps: lift by the radiology row, female rest room, stairs, male rest room, power room (north to south).
  (978, 535, 1040, 572, "Lift (Centre)", "lift", "W", .5),
  (978, 575, 1230, 613, "Rest Room (Female)", "restroom", "W", .5),
  (978, 652, 1230, 690, "Rest Room (Male)", "restroom", "W", .5),
  (978, 700, 1062, 745, "Power Room", "service", "W", .5),
  # West entrance (courtyard doors): a lift on each side of the doors.
  (800, 555, 890, 600, "Lift (West Entrance North)", "lift", "S", .5),
  (800, 655, 890, 700, "Lift (West Entrance South)", "lift", "N", .5),

  # ---------------- Ground Floor-1 (south-west wing) ----------------
  (169, 750, 229, 800, "Ultrasound (OG)", "diagnostics", "E", .5),
  (169, 800, 229, 850, "OG Consultation Room 1", "opd", "E", .5),
  (169, 900, 229, 950, "OG Consultation Room 2", "opd", "E", .5),
  (169, 950, 229, 995, "OG Consultation Room 3", "opd", "E", .5),
  (229, 900, 349, 995, "OG Waiting Area", "opd", "N", .5),
  (349, 750, 409, 800, "Scan Room (OG)", "diagnostics", "W", .5),
  (349, 800, 409, 850, "Endo Gynaecology", "opd", "W", .5),
  (349, 900, 409, 950, "Fetal Medicine", "opd", "W", .5),
  (349, 950, 409, 995, "OG Consultation Room 4", "opd", "W", .5),
  (409, 750, 469, 850, "Fetal Waiting Area", "opd", "S", .5),
  (409, 900, 469, 995, "Colposcopy Room", "opd", "N", .5),
  (469, 750, 529, 800, "HOD Room (Gastro)", "opd", "E", .5),
  (469, 800, 529, 850, "Gastro Consultation Room 1", "opd", "E", .5),
  (469, 900, 529, 950, "Consultation Room (OPD)", "opd", "E", .5),
  (469, 950, 529, 995, "Ortho Consultation Room", "opd", "E", .5),
  (529, 750, 650, 850, "Gastro Waiting Area", "opd", "S", .5),
  (545, 925, 620, 995, "PG Room", "services", "N", .5),
  (650, 750, 710, 800, "Gastro Consultation Room 2", "opd", "W", .5),
  (650, 800, 710, 850, "Gastro Consultation Room 3", "opd", "W", .5),
  (650, 900, 710, 950, "Plastic Surgery Room 1", "opd", "W", .5),
  (650, 950, 710, 995, "Plastic Surgery Room 2", "opd", "W", .5),
  (710, 750, 770, 800, "SGE Consultation Room", "opd", "E", .5),
  (710, 800, 770, 850, "SGO Consultation Room", "opd", "E", .5),
  (710, 900, 770, 950, "Gastro Consultation Room 4", "opd", "E", .5),
  (710, 950, 770, 995, "Gastro Consultation Room 5", "opd", "E", .5),
  (770, 750, 830, 850, "Waiting Area (Bariatric)", "opd", "S", .5),
  (770, 900, 830, 995, "Waiting Area (HPB)", "opd", "N", .5),
  (830, 750, 890, 800, "Bariatric Surgery Room 1", "opd", "W", .5),
  (830, 800, 890, 850, "Bariatric Surgery Room 2", "opd", "W", .5),
  (830, 900, 890, 950, "HPB & Liver Transplant Room 1", "opd", "W", .5),
  (830, 950, 890, 995, "HPB & Liver Transplant Room 2", "opd", "W", .5),

  # ---------------- Ground Floor-2 (south-east wing) ----------------
  (978, 750, 1036, 850, "Billing Store", "service", "S", .5),
  (1036, 750, 1159, 850, "Billing Counters", "services", "S", .5),
  (1159, 750, 1219, 800, "Billing Office", "services", "S", .5),
  (1159, 800, 1219, 850, "Billing", "services", "S", .5),
  (1219, 750, 1279, 800, "Neuro Consultation Room 1", "opd", "E", .5),
  (1219, 800, 1279, 850, "Neuro Consultation Room 2", "opd", "E", .5),
  (1279, 750, 1399, 850, "Neuro Waiting Area", "opd", "S", .5),
  (1399, 750, 1459, 800, "Neuro Consultation Room 3", "opd", "W", .5),
  (1399, 800, 1459, 850, "Neuro Consultation Room 4", "opd", "W", .5),
  (1459, 750, 1519, 850, "Procedure & Dressing Room", "opd", "E", .5),
  (1525, 752, 1640, 785, "Endoscopy Room", "diagnostics", "S", .5),
  (1519, 785, 1640, 850, "Endoscopy Waiting Area", "diagnostics", "S", .5),
  (1640, 750, 1700, 800, "Dental Consultation Room 1", "opd", "W", .5),
  (1640, 800, 1700, 850, "Dental Consultation Room 2", "opd", "W", .5),
  (1700, 750, 1760, 800, "Onco Consultation Room 1", "opd", "E", .5),
  (1700, 800, 1760, 850, "Tumour Board Room", "opd", "E", .5),
  (1760, 750, 1880, 850, "GI Surgery Waiting Area", "opd", "S", .5),
  (1880, 750, 1940, 800, "Onco Consultation Room 2", "opd", "W", .5),
  (1880, 800, 1940, 850, "Onco Consultation Room 3", "opd", "W", .5),
  (978, 900, 1036, 995, "Security", "services", "N", .5),
  (1036, 900, 1159, 995, "Insurance Department", "services", "N", .5),
  (1159, 900, 1219, 995, "Medical Social Worker (MSW)", "services", "N", .5),
  (1219, 900, 1279, 950, "Neuro Surgery Room 1", "opd", "E", .5),
  (1219, 950, 1279, 995, "Neuro Surgery Room 2", "opd", "E", .5),
  (1279, 900, 1399, 960, "Waiting Area (Neuro Surgery)", "opd", "N", .5),
  (1279, 960, 1310, 995, "Vaccination Room", "opd", "N", .5),
  (1310, 960, 1399, 995, "Injection Room", "opd", "N", .5),
  (1399, 900, 1459, 950, "Neuro Surgery Room 3", "opd", "W", .5),
  (1399, 950, 1459, 995, "Neuro Surgery Room 4", "opd", "W", .5),
  (1459, 900, 1519, 950, "Surgery Consultation Room 1", "opd", "E", .5),
  (1459, 950, 1519, 995, "Surgery Consultation Room 2", "opd", "E", .5),
  (1519, 900, 1640, 995, "Assessment & Waiting Area", "opd", "N", .5),
  (1640, 900, 1700, 950, "Surgery Consultation Room 3", "opd", "W", .5),
  (1640, 950, 1700, 995, "Surgery Consultation Room 4", "opd", "W", .5),
  (1700, 900, 1760, 950, "Onco Consultation Room 4", "opd", "E", .5),
  (1700, 950, 1760, 995, "Onco Consultation Room 5", "opd", "E", .5),
  (1760, 900, 1880, 995, "GI Surgery Waiting Area 2", "opd", "N", .5),
  (1880, 900, 1940, 950, "Onco Consultation Room 6", "opd", "W", .5),
  (1880, 950, 1940, 995, "Onco Consultation Room 7", "opd", "W", .5),
  (1940, 750, 2181, 995, "Kitchen", "service", "W", .52),

  # ---------------- Main block (entrance lobby) ----------------
  (807, 999, 887, 1085, "Gift Shop", "amenities", "E", .5),
  (562, 1090, 672, 1222, "Pharmacy", "pharmacy", "E", .45),
  (672, 1095, 800, 1135, "Pharmacy Billing", "pharmacy", "S", .5),
  (800, 1095, 840, 1135, "HOD Pharmacy", "pharmacy", "S", .5),
  (840, 1095, 890, 1135, "Drug Counselling Room", "pharmacy", "S", .5),
  (1010, 1095, 1066, 1135, "Statue", "amenities", "S", .5),
  (1066, 1095, 1123, 1135, "Manager Security", "services", "S", .5),
  (1123, 1095, 1180, 1135, "MCR", "services", "S", .5),
  (995, 1180, 1065, 1226, "Main Reception", "services", "N", .5),
  (1180, 1090, 1307, 1222, "Medical Records Department (MRD)", "services", "W", .45),

  # ---------------- From the on-site "Emergency egress route plan" (photo): areas beyond the A-Block drawing.
  # Positions are approximate (read off a photo); fine-tune them in the admin editor.
  (790, -120, 1050, 8, "Blood Bank", "diagnostics", "S", .5),
  (1060, -120, 1335, 8, "Pathology", "diagnostics", "S", .5),
  (380, -120, 780, 8, "Administrative Office", "services", "S", .5),
  (1455, -110, 1720, 10, "Clinical Biochemistry", "diagnostics", "S", .5),
  (1720, -110, 1885, 10, "Mycology", "diagnostics", "S", .5),
  (1945, -110, 2400, 10, "Laboratory Rooms", "diagnostics", "S", .5),
  (1455, 50, 1700, 146, "HICC (Infection Control)", "services", "N", .5),
  (1700, 50, 1885, 146, "Laboratory Office", "services", "N", .5),
  (1945, 50, 2400, 146, "Microbiology", "diagnostics", "N", .5),
  (1945, 300, 2100, 440, "Psychiatry Room 1", "opd", "S", .5),
  (2100, 300, 2250, 440, "Psychiatry Room 2", "opd", "S", .5),
  (2250, 300, 2400, 440, "Psychiatry Room 3", "opd", "S", .5),
  (2005, 500, 2100, 645, "Psychiatry Waiting Area", "opd", "N", .5),
  (1945, 500, 2003, 560, "Lift (Psychiatry Wing)", "lift", "N", .5),
  (1945, 562, 2003, 645, "Staircase (Psychiatry Wing)", "stairs", "W", .5),
  (2100, 500, 2250, 645, "Psychiatry Room 4", "opd", "N", .5),
  (2250, 500, 2400, 645, "Psychiatry Room 5", "opd", "N", .5),

  # ---------------- Stairs and lifts ----------------
  (105, 852, 162, 898, "West Staircase (Outside)", "stairs", "E", .5),
  (978, 615, 1062, 650, "Central Staircase", "stairs", "W", .5),
  (978, 1003, 1062, 1050, "Lobby Staircase", "stairs", "W", .5),
  (978, 1053, 1012, 1085, "Lobby Lift", "lift", "W", .5),
  (562, 1222, 612, 1290, "Pharmacy Staircase", "stairs", "N", .5),
  (1257, 1222, 1307, 1290, "MRD Staircase", "stairs", "N", .5),
  (1355, 683, 1405, 745, "East Staircase & Lift", "stairs", "N", .5),
]

# Corridors (walkways): routes run along their centre lines.
W = [
  (108, 355, 1890, 405, "North corridor"),
  (162, 850, 1940, 900, "South corridor"),
  (890, 150, 978, 1300, "Central spine"),
  (672, 1138, 1180, 1176, "Lobby"),
  (650, 255, 770, 505, "Emergency waiting hall"),
  (229, 750, 349, 995, "OG waiting hall"),
  (409, 750, 469, 850, "Fetal waiting hall"),
  (529, 750, 650, 925, "Gastro waiting hall"),
  (770, 750, 830, 995, "Bariatric / HPB waiting hall"),
  (1279, 750, 1399, 960, "Neuro waiting hall"),
  (1519, 785, 1640, 995, "Endoscopy waiting hall"),
  (1760, 750, 1880, 995, "GI Surgery waiting hall"),
  (420, 405, 446, 560, "Emergency entrance"),
  (890, 508, 1760, 532, "North link"),
  (1705, 505, 1753, 750, "East link"),
  (757, 605, 890, 650, "West portico walk"),
  (420, 562, 800, 590, "Portico path"),
  (770, 562, 800, 650, "West portico link"),
  (1365, 532, 1395, 690, "Courtyard path"),
  (890, 150, 1390, 195, "Ramp"),
  (1340, 10, 1390, 195, "Lab link"),
  (380, 10, 2400, 50, "Laboratory corridor"),
  (1885, 10, 1945, 660, "East wing corridor"),
  (1945, 440, 2400, 500, "Psychiatry wing corridor"),
  (1753, 605, 1945, 645, "East courtyard walk"),
  (1795, 640, 1845, 790, "MDC north entrance"),
  (528, 925, 547, 995, "Orthopaedics passage"),
  (620, 925, 650, 995, "Orthopaedics passage 2"),
  (1100, 750, 1159, 900, "Billing counter hall"),
  (468, 380, 529, 505, "Emergency reception hall"),
]

# Entrances / start points.
P = [
  ("main-entrance", "entrance", "Main Entrance – Portico (A Block)", 934, 1300),
  ("emergency-entrance", "entrance", "Emergency Entrance (A Block)", 433, 560),
  ("west-portico", "entrance", "West Entrance (A Block)", 765, 628),
  ("ramp-entrance", "entrance", "Ramp Entrance (A Block)", 1300, 172),
  ("main-reception-kiosk", "kiosk", "Main Reception", 1030, 1160),
  ("psychiatry-exit", "entrance", "Psychiatry Wing Entrance (A Block)", 1915, 660),
  ("west-entrance-reception", "kiosk", "West Entrance Reception", 800, 628),
  # Emergency exits from the wall maps.
  ("exit-billing", "exit", "Emergency Exit – near Billing (A Block)", 982, 722),
  ("exit-ramp", "exit", "Emergency Exit – Ramp end (A Block)", 886, 172),
  ("exit-og", "exit", "Emergency Exit – OB-GYN side (A Block)", 166, 875),
]

# Outdoor features drawn round the building (not rooms; not routed).
# kind: portico (covered, pillars), driveway, ramp, lawn, courtyard, shaft, path (paved footpath)
O = [
  ("portico", "Main Portico", 802, 1290, 1066, 1465),
  ("portico", "Emergency Portico", 168, 505, 405, 560),
  ("portico", "West Portico", 757, 555, 800, 700),
  ("driveway", "Drop-off Drive", 130, 597, 700, 676),
  ("ramp", "Ramp", 978, 150, 1340, 195),
  ("courtyard", "Courtyard", 1222, 565, 1695, 745),
  ("shaft", "Duct", 1330, 512, 1390, 565),
  ("shaft", "Duct", 1390, 532, 1680, 565),
  ("lawn", "Garden", 168, 676, 700, 745),
  # Paved footpaths outside the building that routes use.
  ("path", "Footpath", 420, 562, 800, 590),
  ("path", "Footpath", 418, 505, 448, 562),
  ("path", "Footpath", 843, 605, 890, 650),
  ("lawn", "Garden", 1066, 1290, 1320, 1465),
  ("lawn", "Garden", 540, 1290, 802, 1465),
  # Building floor plates (the floor slab is drawn only where the building is).
  ("plate", "Emergency wing", 105, 252, 890, 508),
  ("plate", "Radiology wing", 975, 252, 1828, 508),
  ("plate", "Central spine", 887, 195, 981, 1300),
  ("plate", "North link", 890, 505, 1760, 535),
  ("plate", "East link", 1699, 505, 1760, 750),
  ("plate", "Services core", 975, 505, 1242, 747),
  ("plate", "East stair", 1352, 680, 1408, 750),
  ("plate", "Ground Floor-1", 102, 747, 890, 998),
  ("plate", "Ground Floor-2", 975, 747, 2184, 998),
  ("plate", "Lobby link", 804, 995, 1065, 1090),
  ("plate", "Main block", 559, 1087, 1310, 1296),
  ("plate", "Laboratory block", 1337, -115, 2405, 150),
  ("plate", "Blood bank & pathology", 377, -125, 1345, 55),
  ("plate", "West entrance", 797, 552, 890, 703),
  ("plate", "Ramp link", 1337, 145, 1393, 198),
  ("plate", "Spine north end", 887, 147, 981, 198),
  ("plate", "Radiology corridor end", 1758, 352, 1888, 408),
  ("plate", "East wing", 1882, 145, 2405, 663),
  ("plate", "East courtyard walk", 1750, 602, 1948, 648),
  ("plate", "MDC north entrance", 1792, 645, 1848, 750),
]

RN = {'Neuro Consultation Room 1': ('Neurology Room 1', '60 neuro'), 'Neuro Consultation Room 2': ('Neurology Room 2', '60 neuro'), 'Neuro Consultation Room 3': ('Neurology Room 3', '60 neuro'), 'Neuro Consultation Room 4': ('Neurology Room 4', '60 neuro'), 'Neuro Waiting Area': ('Neurology Waiting Area', '60 neuro'), 'Neuro Surgery Room 1': ('Neuro Surgery Room 1', '69'), 'Neuro Surgery Room 2': ('Neuro Surgery Room 2', '69'), 'Neuro Surgery Room 3': ('Neuro Surgery Room 3', '69'), 'Neuro Surgery Room 4': ('Neuro Surgery Room 4', '69'), 'Waiting Area (Neuro Surgery)': ('Neuro Surgery Waiting Area', '69'), 'Dental Consultation Room 1': ('Gastroenterology Room 1', '59 gastrology gastro'), 'Dental Consultation Room 2': ('Gastroenterology Room 2', '59 gastrology gastro'), 'Endoscopy Waiting Area': ('Gastroenterology & Endoscopy Waiting', '59 gastrology gastro'), 'Surgery Consultation Room 1': ('HPBLT / Surgical Gastro Room 1', '50 hpblt surgical gastro'), 'Surgery Consultation Room 2': ('HPBLT / Surgical Gastro Room 2', '50 hpblt surgical gastro'), 'Surgery Consultation Room 3': ('HPBLT / Surgical Gastro Room 3', '50 hpblt surgical gastro'), 'Surgery Consultation Room 4': ('HPBLT / Surgical Gastro Room 4', '50 hpblt surgical gastro'), 'Assessment & Waiting Area': ('Surgical Gastro Assessment & Waiting', '50 hpblt'), 'Onco Consultation Room 1': ('OPD (MDC) Room 1', '40 mdc opd'), 'Onco Consultation Room 2': ('OPD (MDC) Room 2', '40 mdc opd'), 'Onco Consultation Room 3': ('OPD (MDC) Room 3', '40 mdc opd'), 'Onco Consultation Room 4': ('OPD (MDC) Room 4', '40 mdc opd'), 'Onco Consultation Room 5': ('OPD (MDC) Room 5', '40 mdc opd'), 'Onco Consultation Room 6': ('OPD (MDC) Room 6', '40 mdc opd'), 'Onco Consultation Room 7': ('OPD (MDC) Room 7', '40 mdc opd'), 'GI Surgery Waiting Area': ('OPD (MDC) Waiting Area', '40 mdc opd'), 'GI Surgery Waiting Area 2': ('OPD (MDC) Waiting Area 2', '40 mdc opd'), 'Billing Counters': ('Billing Counters', '761'), 'Billing': ('Billing', '761'), 'Insurance Department': ('Insurance Department', '343 insurance'), 'Bariatric Surgery Room 1': ('Consultation Room 74A', '74'), 'Bariatric Surgery Room 2': ('Consultation Room 74B', '74'), 'Waiting Area (Bariatric)': ('OPD 74 Waiting Area', '74'), 'HPB & Liver Transplant Room 1': ('Consultation Room 70A', '70'), 'HPB & Liver Transplant Room 2': ('Consultation Room 70B', '70'), 'Waiting Area (HPB)': ('OPD 70 Waiting Area', '70'), 'Gastro Consultation Room 2': ('Paediatrics Room 1', '89 pediatrics child children'), 'Gastro Consultation Room 3': ('Paediatrics Room 2', '89 pediatrics child children'), 'SGE Consultation Room': ('Paediatrics Room 3', '89 pediatrics child children'), 'SGO Consultation Room': ('Paediatrics Room 4', '89 pediatrics child children'), 'Gastro Waiting Area': ('Paediatrics Waiting Area', '89 pediatrics child children'), 'Plastic Surgery Room 1': ('Orthopaedics Room 1', '80 ortho bone'), 'Plastic Surgery Room 2': ('Orthopaedics Room 2', '80 ortho bone'), 'Gastro Consultation Room 4': ('Orthopaedics Room 3', '80 ortho bone'), 'Gastro Consultation Room 5': ('Orthopaedics Room 4', '80 ortho bone'), 'Ortho Consultation Room': ('Orthopaedics Room 5', '80 ortho bone'), 'Scan Room (OG)': ('Scan Room 28', '28 scan fetal'), 'Endo Gynaecology': ('Fetal Medicine Room', '28 fetal'), 'HOD Room (Gastro)': ('Fetal Medicine Office', '28 fetal'), 'Gastro Consultation Room 1': ('Consultation Room 28', '28'), 'Consultation Room (OPD)': ('Consultation Room 25', '25'), 'OG Consultation Room 1': ('Obstetrics & Gynaecology Room 1', '99 og obg pregnancy'), 'OG Consultation Room 2': ('Obstetrics & Gynaecology Room 2', '99 og obg pregnancy'), 'OG Consultation Room 3': ('Obstetrics & Gynaecology Room 3', '99 og obg pregnancy'), 'OG Consultation Room 4': ('Obstetrics & Gynaecology Room 4', '99 og obg pregnancy'), 'OG Waiting Area': ('Obstetrics & Gynaecology Waiting Area', '99 og obg pregnancy'), 'Consultation Room (Casualty)': ('EMD Room 14', '14 emd emergency'), 'Consultation Room (Emergency)': ('EMD Room 15', '15 emd emergency'), 'X-Ray (640 mA)': ('X-Ray 1', 'x-ray xray'), 'X-Ray (300 mA)': ('X-Ray 2', 'x-ray xray'), 'X-Ray (800 mA)': ('X-Ray 3 & 4', 'x-ray xray'), 'Radiology Room': ('X-Ray 11', 'x-ray xray 11'), 'CT Scan': ('CT Scan', '8 ct'), 'MRI Scan': ('MRI Scan', '7 mri'), 'Ultrasound Room 3': ('Ultrasound Room 3', '9 ult usg scan'), 'Ultrasound Room 4': ('Ultrasound Room 4', '9 ult usg scan'), 'Mammography': ('Mammography', '10 mammo')}

TA = {}  # Tamil names, filled from tamil.json if present
ta_path = os.path.join(os.path.dirname(__file__), 'psg_tamil.json')
if os.path.exists(ta_path): TA = json.load(open(ta_path, encoding='utf-8'))

def code_of(name, used):
    c = re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')
    base, i = c, 2
    while c in used: c = f'{base}-{i}'; i += 1
    used.add(c); return c

used = set()
rooms = []
for x0, y0, x1, y1, name, cat, side, pos in R:
    assert x1 > x0 and y1 > y0, name
    name, kw = RN.get(name, (name, ''))
    w, d = ml(x1 - x0), ml(y1 - y0)
    assert w >= 1 and d >= 1, (name, w, d)
    rooms.append(dict(code=code_of(name, used), floor_id='G', name_en=name, name_ta=TA.get(name, name), category=cat,
                      door_side=side, door_pos=pos, door_width=1.4 if min(w, d) > 2 else 1.0, link_group=None, keywords=kw,
                      room_no=None, searchable=cat not in ('service',), x=mx(x0), z=mz(y0), w=w, d=d))
# Doors whose link to the corridor would otherwise cut through a neighbouring room
# (found by src/__tests__/pathAudit.test.js with the app's own router).
DOOR_FIX = {'Emergency Waiting': ('N', .7), 'Radiology Office': ('S', .5), 'Gastroenterology Room 1': ('W', .85),
            'Neuro Surgery Room 2': ('E', .15), 'Neuro Surgery Room 4': ('W', .15), 'Shop': ('N', .15),
            'CMO Room': ('W', .5), 'Billing Office': ('W', .5), 'Orthopaedics Room 2': ('W', .5)}
for r in rooms:
    if r['name_en'] in DOOR_FIX: r['door_side'], r['door_pos'] = DOOR_FIX[r['name_en']]
walkways = [dict(floor_id='G', name=n, kind='ramp' if n == 'Ramp' else 'corridor', x=mx(x0), z=mz(y0), w=ml(x1 - x0), d=ml(y1 - y0)) for x0, y0, x1, y1, n in W]

starts = [dict(code=c, floor_id='G', kind=k, name_en=n, name_ta=TA.get(n, n), x=mx(x), z=mz(y),
               direction='both', is_main=(c == 'main-entrance'), photo_url='') for c, k, n, x, y in P]
outdoor = [dict(floor_id='G', kind=k, name=n, x=mx(x0), z=mz(y0), w=ml(x1 - x0), d=ml(y1 - y0)) for k, n, x0, y0, x1, y1 in O]

# Building blocks. The ground floor ('G') is the whole site; each block's upper floors are '<block>-<level>'.
# Block A's footprint is the box round its ground-floor plates.
pl = [o for o in outdoor if o['kind'] == 'plate']
bx0 = min(o['x'] for o in pl); bz0 = min(o['z'] for o in pl)
bx1 = max(o['x'] + o['w'] for o in pl); bz1 = max(o['z'] + o['d'] for o in pl)
blocks = [dict(id='A', name_en='A Block – Super Speciality', name_ta='ஏ பிளாக்', storeys=4, x=round(bx0, 2), z=round(bz0, 2), w=round(bx1 - bx0, 2), d=round(bz1 - bz0, 2), sort=0)]

# Campus entrance and the A Block entrance hall, in map units (1 = 2.5 m), from the site photos and
# video (Dec 2026): the white PSG HOSPITALS / PSG IMSR arch on twin pillars, the avenue from it
# straight up to the main portico, lawns either side; in the hall, the upper-floor balcony along the
# four sides — above the pharmacy, the corridor opening, MRD and the entrance (steel railing, glass PSG panels), the four founders' busts over the corridor opening and
# the Selva Ganapathi shrine to its left. All editable in the admin.
campus = [
    dict(floor_id='G', kind='arch', name='Entrance arch', x=-11.2, z=41.0, w=8.2, d=1.4, meta=dict(title='PSG Hospitals', subtitle='PSG IMSR')),
    dict(floor_id='G', kind='road', name='Main avenue', x=-8.6, z=22.2, w=3.0, d=26.0, points=[[-7.08, 47.5], [-7.08, 35.0], [-7.08, 22.2]], width=3.0),
    dict(floor_id='G', kind='lawn', name='Avenue lawn', x=-14.5, z=25.0, w=5.6, d=14.0),
    dict(floor_id='G', kind='lawn', name='Avenue lawn', x=-4.9, z=25.0, w=5.6, d=14.0),
    dict(floor_id='G', kind='balcony', name='Entrance hall balcony', x=-19.3, z=9.3, w=24.5, d=6.97, meta=dict(sides='NSEW', depth=1.0, elev=1.35)),
]
for o in campus: o.setdefault('points', None); o.setdefault('width', None); o.setdefault('meta', None)
photos = [
    dict(floor_id='G', title='Selva Ganapathi', x=-9.45, z=11.3, rot=0, w=0.5, style='shrine', image_url='/assets/selva-ganapathi.jpg', active=True, elev=0),
    dict(floor_id='G', title='PSG Founders', x=-7.08, z=10.95, rot=0, w=1.7, style='ledge', image_url='/assets/founders-busts.jpg', active=True, elev=0.68),
]

seed = dict(blocks=blocks, settings=dict(hospital_name='PSG Hospitals', hospital_name_ta='பி.எஸ்.ஜி மருத்துவமனை'),
            floors=[dict(id='G', level=0, block_id=None, name_en='Ground Floor', name_ta='தரைத்தளம்')],
            rooms=rooms, walkways=walkways, start_points=starts, outdoor=outdoor + campus, events=[], photo_points=photos)
root = os.path.dirname(os.path.dirname(__file__))
json.dump(seed, open(os.path.join(root, 'src/data/hospitalSeed.json'), 'w', encoding='utf-8'), ensure_ascii=False, indent=1)

def q(v):
    if v is None: return 'null'
    if isinstance(v, bool): return 'true' if v else 'false'
    if isinstance(v, (int, float)): return repr(v)
    if isinstance(v, (list, dict)): return "'" + json.dumps(v).replace("'", "''") + "'::jsonb"
    return "'" + str(v).replace("'", "''") + "'"
def ins(table, rows):
    if not rows: return ''
    cols = list(rows[0].keys())
    vals = ',\n'.join('(' + ','.join(q(r[c]) for c in cols) + ')' for r in rows)
    return f'insert into public.{table} ({",".join(cols)}) values\n{vals};\n'
sql = '-- PSG Hospitals A-Block ground floor seed (generated by scripts/psg_trace.py)\n'
sql += ins('nav_settings', [dict(id=1, **seed['settings'])]) + ins('nav_blocks', blocks)
sql += ins('nav_floors', seed['floors']) + ins('nav_rooms', rooms) + ins('nav_walkways', walkways) + ins('nav_start_points', starts) + ins('nav_outdoor', outdoor) + ins('nav_outdoor', campus) + ins('nav_photo_points', photos)
open(os.path.join(root, 'supabase/hospital_seed.sql'), 'w', encoding='utf-8').write(sql)
print(len(rooms), 'rooms', len(walkways), 'walkways', len(starts), 'starts', len(outdoor), 'outdoor')
