"""Extract the supplied BA BAO Word menu into a reviewable catalog JSON file.

Run with the bundled workspace Python: prepare-ba-bao-menu.py INPUT.docx OUTPUT.json
The compact drink list below follows the unstructured drink pages of that file.
"""

import json
import re
import sys
from pathlib import Path

from docx import Document


document = Document(sys.argv[1])
output = Path(sys.argv[2])
items = []


def cents(text):
    match = re.search(r"(\d+),([0-9]{2})", text)
    if not match:
        raise ValueError(f"Missing euro amount: {text!r}")
    return int(match.group(1)) * 100 + int(match.group(2))


def add(code, name, price, category, description="", buffet="NONE", item_type="FOOD"):
    if any(item["code"] == code for item in items):
        raise ValueError(f"Duplicate code: {code}")
    items.append({
        "code": code,
        "name": name.strip(),
        "name_de": name.strip(),
        "price": price if isinstance(price, int) else cents(price),
        "category": category,
        "description_de": description.strip() or None,
        "item_type": item_type,
        "buffet_availability": buffet,
        "included_in_buffet": buffet in ("BOTH", "DINNER"),
        "extra_price": 0 if buffet in ("BOTH", "DINNER") else (price if isinstance(price, int) else cents(price)) // (2 if buffet == "HALF" else 1),
    })


buffet_categories = {
    1: "buffet-sushi", 2: "buffet-sushi", 3: "buffet-sushi", 4: "buffet-sushi",
    5: "buffet-sushi", 6: "buffet-sushi", 7: "buffet-sushi", 8: "buffet-sushi",
    9: "buffet-sushi", 10: "buffet-sushi", 11: "buffet-warm", 12: "buffet-warm",
    13: "buffet-warm", 14: "buffet-warm", 15: "buffet-warm", 16: "buffet-dessert",
}
for table_index, category in buffet_categories.items():
    for row in document.tables[table_index].rows[1:]:
        number, name, description, price, buffet = [cell.text.strip() for cell in row.cells]
        if not number.isdecimal():
            raise ValueError(f"Unexpected buffet row {table_index}: {number!r}")
        availability = "HALF" if 177 <= int(number) <= 181 else "DINNER" if buffet == "Ab" else "BOTH" if buffet == "Mi & Ab" else None
        if availability is None:
            raise ValueError(f"Unknown buffet eligibility for {number}: {buffet!r}")
        add(f"B{number}", f"{number}. {name}", price, category, description, availability)


numbered_pattern = re.compile(r"(?m)^\s*(\d+)\.\s+(.+?)\s+[—–-]\s+(\d+,\d{2})\s*€")
for table_index, category in [(17, "ala-starters"), (18, "ala-starters"), (19, "ala-mains"), (20, "ala-sushi")]:
    for cell in document.tables[table_index].rows[0].cells:
        source = cell.text
        matches = list(numbered_pattern.finditer(source))
        for position, match in enumerate(matches):
            description = source[match.end():matches[position + 1].start() if position + 1 < len(matches) else len(source)]
            description = re.sub(r"\s+", " ", description).strip()
            number, name, price = match.groups()
            add(f"A{number}", f"{number}. {name}", price, category, description)


set_pattern = re.compile(r"(?m)^\s*(M\d+)\s+(.+?)\s+(\d+,\d{2})\s*€")
for cell in document.tables[21].rows[0].cells:
    source = cell.text.split("DESSERTS", 1)[0]
    matches = list(set_pattern.finditer(source))
    for position, match in enumerate(matches):
        description = source[match.end():matches[position + 1].start() if position + 1 < len(matches) else len(source)]
        description = re.sub(r"\s+", " ", description).strip()
        code, name, price = match.groups()
        add(code, f"{code}. {name}", price, "sushi-sets", description, item_type="COMBO")


dessert_source = document.tables[21].rows[0].cells[1].text.split("DESSERTS", 1)[1]
dessert_pattern = re.compile(r"(?m)^\s*(2[1-4])\.\s+(.+?)\s+[—–-]\s+(\d+,\d{2})\s*€")
dessert_matches = list(dessert_pattern.finditer(dessert_source))
for position, match in enumerate(dessert_matches):
    description = dessert_source[match.end():dessert_matches[position + 1].start() if position + 1 < len(dessert_matches) else len(dessert_source)]
    description = re.sub(r"\s+", " ", description).strip()
    number, name, price = match.groups()
    add(f"D{number}", f"{number}. {name}", price, "ala-dessert", description)


def drinks(category, rows):
    for name, price in rows:
        add(f"G{len([i for i in items if i['item_type'] == 'DRINK']) + 1:03d}", name, price, category, item_type="DRINK")


drinks("soft-drinks", [
    ("Mineralwasser Still 0,25 l", "3,20"), ("Mineralwasser Still 0,75 l", "7,20"),
    ("Mineralwasser Sprudel 0,25 l", "3,20"), ("Mineralwasser Sprudel 0,75 l", "7,20"),
    *[(f"{name} {size}", price) for name in ("Pepsi", "Pepsi Max", "7UP", "Mirinda Orange", "Schwip Schwap") for size, price in (("0,3 l", "3,90"), ("0,45 l", "5,20"))],
    *[(f"{name} {size}", price) for name in ("Lycheeschorle", "Rhabarberschorle", "Apfelschorle", "Maracujaschorle", "Mangoschorle", "Johannisbeerschorle") for size, price in (("0,3 l", "3,90"), ("0,45 l", "5,20"))],
    *[(f"{name} Saft {size}", price) for name in ("Lychee", "Rhabarber", "Apfel", "Maracuja", "Mango", "Johannisbeere") for size, price in (("0,3 l", "4,90"), ("0,45 l", "6,90"))],
])
drinks("lemonades", [
    *[(f"{name} 0,45 l", "7,90") for name in ("Sakura Lemonade", "Yuzu Butterfly Lemonade", "Lemongrass Pandan Fizz", "Lychee Rainbow Soda")],
    ("Lemongrass Ginger Lemonade 0,4 l", "6,90"), ("Asian Garden", "6,90"),
    ("Chai Lemon Soda", "6,50"), ("Lychee Rose", "7,50"), ("Berry Mojito", "6,50"),
])
drinks("cocktails", [
    *[(name, "9,90") for name in ("Pandan Spritz", "Yuzu Spritz", "Sakura Spritz", "Lychee Spritz")],
    ("Aperol Spritz", "8,90"), ("Hugo", "8,90"), ("Lillet Wild Berry", "9,50"),
    ("Limoncello Spritz", "9,50"), ("Campari Spritz", "8,90"),
    ("Pandan Zero Spritz", "7,90"), ("Hugo Zero", "7,50"), ("Bitter Zero Spritz", "7,50"),
    ("Chai Whisky Highball", "9,90"), ("Saigon Mule", "9,90"),
    ("Lychee Martini", "10,50"), ("Passion Thai", "10,50"),
    ("Espresso Martini", "10,50"), ("Sake Mojito", "10,50"),
])
drinks("spirits", [
    ("Suntory Toki 4 cl", "9,50"), ("Nikka 4 cl", "11,50"), ("Hibiki 4 cl", "16,50"),
    *[(name, "9,50") for name in ("Gin & Tonic", "Vodka Lemon", "Vodka 7UP", "Whisky Cola")],
    *[(name, "9,90") for name in ("Cuba Libre", "Moscow Mule", "Gin Wild Berry")],
    ("Jack Daniel’s & Cola", "10,50"), ("Roku Gin & Tonic", "11,50"),
    ("Tanqueray Gin 4 cl", "7,50"), ("Roku Japanese Gin 4 cl", "9,50"), ("Hendrick’s Gin 4 cl", "9,50"),
    ("Absolut Vodka 4 cl", "7,00"), ("Grey Goose 4 cl", "10,50"),
    ("Havana Club 3 Años 4 cl", "7,50"), ("Planteray Original Dark 4 cl", "8,50"),
    ("Jack Daniel’s 4 cl", "7,50"), ("Johnnie Walker Black Label 4 cl", "8,50"),
    ("Olmeca Altos Plata 4 cl", "7,50"), ("Olmeca Altos Reposado 4 cl", "8,50"),
    ("Mixer: Tonic / Bitter Lemon / Ginger Beer / Wild Berry", "3,00"),
    ("Mixer: Pepsi / Pepsi Max / 7UP", "2,50"),
])
drinks("beer-wine", [
    *[(f"{name} {size}", price) for name in ("Radeberger Pilsner", "Radler") for size, price in (("0,3 l", "4,20"), ("0,5 l", "5,80"))],
    ("Oberdorfer Helles 0,5 l", "5,50"), ("Schöfferhofer Weizen Naturtrüb 0,5 l", "5,50"),
    ("Radeberger Alkoholfrei 0,33 l", "4,50"), ("Schöfferhofer Weizen 0,0 % 0,5 l", "5,50"),
    ("Oberdorfer Helles 0,0 % 0,5 l", "5,50"),
    *[(f"{name} 0,33 l", "4,90") for name in ("Asahi Super Dry", "Kirin Ichiban", "Singha", "Saigon Beer")],
    *[(f"{name} {size}", price) for name, glass, bottle in (
        ("Riesling trocken", "7,50", "26,00"), ("Grauburgunder", "7,50", "26,00"),
        ("Sauvignon Blanc", "8,20", "29,00"), ("Rosé trocken", "7,50", "26,00"),
        ("Primitivo", "8,20", "29,00"), ("Spätburgunder", "8,20", "29,00"),
    ) for size, price in (("0,2 l", glass), ("0,75 l", bottle))],
    ("Prosecco 0,1 l", "6,50"), ("Prosecco 0,75 l", "32,00"),
])
drinks("tea-coffee", [
    ("Junmai Sake 0,1 l", "7,50"), ("Junmai Sake 0,3 l", "19,50"),
    ("Junmai Ginjo 0,1 l", "9,50"), ("Junmai Ginjo 0,3 l", "25,00"),
    ("Umeshu 0,1 l", "7,50"),
    ("Hot Hibiscus Tea", "5,50"), ("Hot Jasmine Tea", "4,50"),
    ("Hot Mint", "4,50"), ("Hot Ginger", "5,50"),
    ("Espresso", "2,90"), ("Espresso Doppio", "4,20"), ("Café Crème", "3,50"),
    ("Cappuccino", "4,20"), ("Latte Macchiato", "4,50"),
])


expected_buffet = set(range(100, 245)) - {118, 200, 237, 238}
actual_buffet = {int(item["code"][1:]) for item in items if item["code"].startswith("B")}
if expected_buffet != actual_buffet:
    raise ValueError(f"Buffet numbers differ: missing={sorted(expected_buffet - actual_buffet)}, extra={sorted(actual_buffet - expected_buffet)}")
expected_sets = {f"M{n}" for n in range(1, 11)}
actual_sets = {item["code"] for item in items if item["code"].startswith("M")}
if expected_sets != actual_sets:
    raise ValueError(f"Sushi sets differ: {sorted(expected_sets ^ actual_sets)}")
if len([i for i in items if i["code"].startswith("D")]) != 4:
    raise ValueError("Expected four à-la-carte desserts")

output.write_text(json.dumps(items, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
print(f"Wrote {len(items)} menu items to {output}")
