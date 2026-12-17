# Blog Post Ideas: Cut-to-Weld Quoting, Vector QR/DataMatrix Travelers & Multi-Mode Remnant Costing (`v1.2` #4)

## 1. Fabricator / Shop Owner Angle: "Stop Giving Away Press-Brake Setups and Weld Wire in Your Quotes"
- **Hook:** Most CNC plasma shops quote steel weight + burn time, then lose their margin on press-brake V-die changeovers, weld wire/gas, and manual jig fit-up.
- **Key Takeaways:**
  - Pulling exact linear weld meters, filler wire mass (with MIG/TIG/STICK deposition efficiency), and per-V-die press-brake tonnage directly from the live B-Rep assembly.
  - Side-by-side **Tab-and-Slot & Tube Origami ROI** showing net labor-hour and dollar savings *after* subtracting the real extra plasma pierces and slot cut length.
  - Five honest ways to price remnants and skeleton scrap (from full gross sheet to harvested drop credit to consumed rack remnant cost basis using exact polygon area).

## 2. Software / CAM Engineer Angle: "Pure-Go ISO/IEC 16022 ECC200 DataMatrix & QR V1-V10 Directly Inside Vector PDFs"
- **Hook:** Zero CGO, zero external barcode fonts, zero raster blur on 203 DPI shop label printers.
- **Key Takeaways:**
  - Expanding a pure-Go QR encoder from V1-V4 to V1-V10 (16-bit V10 counts, 2-group unequal Reed-Solomon interleaving, BCH(18,6) version info strips).
  - Implementing ISO/IEC 16022 ECC200 DataMatrix from scratch (`10x10..44x44` including 2x2 internal alignment crossbars, 253-state randomized padding, $\alpha^1$-rooted GF(256) `0x12D` Reed-Solomon, and Utah placement with corner cases 1-4) coalesced into horizontal `pdf.Rect` runs.
  - Multi-generation parent-child remnant lineage in SQLite with Heat/Lot inheritance, cycle rejection, and delete-session protection for parents that already spawned child drops.
