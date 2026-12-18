#!/usr/bin/env python3
"""
Promo Video Generator for KoraDesk - Real Interface & Executive Pacing
Features:
- Real cropped screenshots of the live KoraDesk interface (Dashboard, Drawer, Board, Journal, Messagerie, Projets).
- Relaxed reading speed (6.5s per slide, 84.5s total) so business leaders have ample time to read without pausing.
- High-contrast, large typography (34px - 68px).
- Dynamic dialogue between Marc (PME Director), Awa (KoraDesk Expert), and Sarah (Field Supervisor).
- Synchronized corporate harmonic audio (84.5s, 13 chords).
"""

import os
import math
import wave
import subprocess
import shutil
import numpy as np
from PIL import Image, ImageDraw, ImageFont

SLIDE_WIDTH = 1920
SLIDE_HEIGHT = 1080
SLIDE_DURATION = 6.5  # seconds per slide (comfortable, unhurried reading)
NUM_SLIDES = 13
TOTAL_DURATION = SLIDE_DURATION * NUM_SLIDES  # 84.5 seconds
OUTPUT_DIR = "/Users/x/development/koradesk/scripts/promo_assets"

os.makedirs(OUTPUT_DIR, exist_ok=True)

# Avatar paths
AVATAR_DIRECTEUR_PATH = os.path.join(OUTPUT_DIR, "avatar_directeur.jpg")
AVATAR_EXPERTE_PATH = os.path.join(OUTPUT_DIR, "avatar_experte.jpg")
AVATAR_COLLABORATRICE_PATH = os.path.join(OUTPUT_DIR, "avatar_collaboratrice.jpg")

# Real screenshot paths
SCREEN_DASHBOARD = os.path.join(OUTPUT_DIR, "crop_dashboard.png")
SCREEN_DRAWER = os.path.join(OUTPUT_DIR, "crop_drawer.png")
SCREEN_BOARD = os.path.join(OUTPUT_DIR, "crop_board.png")
SCREEN_JOURNAL = os.path.join(OUTPUT_DIR, "crop_journal.png")
SCREEN_MESSAGERIE = os.path.join(OUTPUT_DIR, "crop_messagerie.png")
SCREEN_PROJETS = os.path.join(OUTPUT_DIR, "crop_projets.png")

# Font configurations
FONT_BOLD_PATH = "/System/Library/Fonts/Supplemental/Arial Bold.ttf"
FONT_REG_PATH = "/System/Library/Fonts/Supplemental/Arial.ttf"

def get_font(size, bold=False):
    path = FONT_BOLD_PATH if bold else FONT_REG_PATH
    try:
        return ImageFont.truetype(path, size)
    except Exception:
        return ImageFont.load_default()

def draw_rounded_rect(draw, bbox, radius, fill, outline=None, width=1):
    draw.rounded_rectangle(bbox, radius=radius, fill=fill, outline=outline, width=width)

def wrap_text(text, font, max_width, draw):
    words = text.split()
    lines = []
    current_line = []
    for word in words:
        test_line = ' '.join(current_line + [word])
        bbox = draw.textbbox((0, 0), test_line, font=font)
        w = bbox[2] - bbox[0]
        if w <= max_width:
            current_line.append(word)
        else:
            if current_line:
                lines.append(' '.join(current_line))
                current_line = [word]
            else:
                lines.append(word)
                current_line = []
    if current_line:
        lines.append(' '.join(current_line))
    return lines

_avatar_cache = {}

def get_circular_avatar(avatar_path, size=130, border_color="#123B70", border_width=4):
    """Loads image, crops to circle, and adds a thick colored border"""
    cache_key = (avatar_path, size, border_color, border_width)
    if cache_key in _avatar_cache:
        return _avatar_cache[cache_key]

    if not os.path.exists(avatar_path):
        return None

    try:
        im = Image.open(avatar_path).convert("RGBA")
        w, h = im.size
        min_dim = min(w, h)
        left = (w - min_dim) // 2
        top = (h - min_dim) // 2
        im = im.crop((left, top, left + min_dim, top + min_dim))
        im = im.resize((size, size), Image.Resampling.LANCZOS)

        mask = Image.new("L", (size, size), 0)
        mask_draw = ImageDraw.Draw(mask)
        mask_draw.ellipse((0, 0, size, size), fill=255)

        total_size = size + border_width * 2
        output = Image.new("RGBA", (total_size, total_size), (0, 0, 0, 0))
        out_draw = ImageDraw.Draw(output)

        out_draw.ellipse((0, 0, total_size, total_size), fill=border_color)
        output.paste(im, (border_width, border_width), mask)

        _avatar_cache[cache_key] = output
        return output
    except Exception as e:
        print(f"Error loading avatar {avatar_path}: {e}")
        return None

def create_base_canvas(slide_index, num_slides):
    """Creates base background with top branding bar and footer"""
    img = Image.new("RGB", (SLIDE_WIDTH, SLIDE_HEIGHT), "#F8FAFC")
    draw = ImageDraw.Draw(img)

    # Top banner background
    draw.rectangle([0, 0, SLIDE_WIDTH, 105], fill="#FFFFFF")
    draw.line([0, 105, SLIDE_WIDTH, 105], fill="#D6E2F1", width=2)

    # Paste Logo
    logo_path = "/Users/x/development/koradesk/web/logo-koradesk.png"
    if os.path.exists(logo_path):
        logo_im = Image.open(logo_path).convert("RGBA")
        logo_h = 56
        logo_w = int(logo_im.width * (logo_h / logo_im.height))
        logo_resized = logo_im.resize((logo_w, logo_h), Image.Resampling.LANCZOS)
        img.paste(logo_resized, (70, 24), logo_resized)
    else:
        f_logo = get_font(34, bold=True)
        draw.text((70, 28), "KoraDesk", font=f_logo, fill="#123B70")

    # Top right badges
    draw_rounded_rect(draw, [SLIDE_WIDTH - 680, 24, SLIDE_WIDTH - 380, 80], radius=8, fill="#EAF1FA", outline="#C2D6EE", width=1)
    f_badge = get_font(18, bold=True)
    draw.text((SLIDE_WIDTH - 655, 38), "COMMIT SOLUTIONS SARL", font=f_badge, fill="#123B70")

    draw_rounded_rect(draw, [SLIDE_WIDTH - 420, 24, SLIDE_WIDTH - 70, 80], radius=8, fill="#0EA5E9")
    f_phone = get_font(18, bold=True)
    draw.text((SLIDE_WIDTH - 400, 39), "WhatsApp : 07 01 00 68 53", font=f_phone, fill="#FFFFFF")

    # Bottom footer bar
    draw.rectangle([0, SLIDE_HEIGHT - 60, SLIDE_WIDTH, SLIDE_HEIGHT], fill="#FFFFFF")
    draw.line([0, SLIDE_HEIGHT - 60, SLIDE_WIDTH, SLIDE_HEIGHT - 60], fill="#E2E8F0", width=1)

    f_foot = get_font(16, bold=False)
    f_foot_b = get_font(16, bold=True)
    draw.text((70, SLIDE_HEIGHT - 40), "KoraDesk · L'Espace Collaboratif Tout-en-Un des Entreprises", font=f_foot, fill="#64748B")

    slide_str = f"Écran {slide_index + 1:02d} / {num_slides:02d}"
    draw.text((SLIDE_WIDTH // 2 - 50, SLIDE_HEIGHT - 40), slide_str, font=f_foot_b, fill="#0284C7")

    draw.text((SLIDE_WIDTH - 580, SLIDE_HEIGHT - 40), "WhatsApp : 07 01 00 68 53 · koradesksupport@gmail.com · Abidjan", font=f_foot_b, fill="#0284C7")

    return img, draw

def draw_speaker_header(img, draw, speaker="marc", quote="", mood="stress"):
    """
    Renders a prominent, highly readable speaker block at y = 125 .. 275.
    Avatar is large (120px), quote is rendered in HUGE, punchy typography (34px).
    """
    y1, y2 = 125, 275
    x1, x2 = 70, SLIDE_WIDTH - 70

    if speaker == "marc":
        name = "Marc · Dirigeant de PME"
        av_path = AVATAR_DIRECTEUR_PATH
        if mood == "stress":
            bg = "#FEF2F2"
            border = "#F87171"
            badge_bg = "#EF4444"
            badge_fg = "#FFFFFF"
            quote_fg = "#991B1B"
            av_border = "#DC2626"
        else:
            bg = "#F0FDF4"
            border = "#86EFAC"
            badge_bg = "#16A34A"
            badge_fg = "#FFFFFF"
            quote_fg = "#14532D"
            av_border = "#16A34A"
    elif speaker == "sarah":
        name = "Sarah · Superviseure Terrain"
        av_path = AVATAR_COLLABORATRICE_PATH
        bg = "#F0FDF4"
        border = "#86EFAC"
        badge_bg = "#15803D"
        badge_fg = "#FFFFFF"
        quote_fg = "#14532D"
        av_border = "#15803D"
    else:  # awa
        name = "Awa · Experte KoraDesk"
        av_path = AVATAR_EXPERTE_PATH
        bg = "#EFF6FF"
        border = "#93C5FD"
        badge_bg = "#1D4ED8"
        badge_fg = "#FFFFFF"
        quote_fg = "#1E3A8A"
        av_border = "#1D4ED8"

    # Background card
    draw_rounded_rect(draw, [x1, y1, x2, y2], radius=18, fill=bg, outline=border, width=2)

    # Large Circular Avatar
    av_size = 120
    av = get_circular_avatar(av_path, size=av_size, border_color=av_border, border_width=4)
    if av:
        img.paste(av, (x1 + 20, y1 + 15), av)

    # Speaker Name Badge
    tx = x1 + 175
    draw_rounded_rect(draw, [tx, y1 + 18, tx + 290, y1 + 54], radius=6, fill=badge_bg)
    draw.text((tx + 14, y1 + 24), name, font=get_font(18, bold=True), fill=badge_fg)

    # HUGE Quote Text (34px bold)
    f_quote = get_font(34, bold=True)
    max_quote_w = x2 - tx - 30
    lines = wrap_text(f"« {quote} »", f_quote, max_quote_w, draw)
    for idx, l in enumerate(lines[:2]):
        draw.text((tx, y1 + 68 + idx * 42), l, font=f_quote, fill=quote_fg)

def draw_real_screen_frame(img, draw, screenshot_path, bbox, title="KoraDesk · Interface Réelle"):
    """
    Renders a realistic browser/macOS frame and pastes the high-res screenshot inside.
    """
    x1, y1, x2, y2 = bbox
    # Outer frame
    draw_rounded_rect(draw, [x1, y1, x2, y2], radius=16, fill="#FFFFFF", outline="#CBD5E1", width=2)
    # Header bar
    h_h = 42
    draw_rounded_rect(draw, [x1, y1, x2, y1 + h_h], radius=16, fill="#F1F5F9")
    draw.rectangle([x1, y1 + 20, x2, y1 + h_h], fill="#F1F5F9")
    draw.line([x1, y1 + h_h, x2, y1 + h_h], fill="#CBD5E1", width=1)

    # 3 macOS colored dots
    draw.ellipse([x1 + 18, y1 + 16, x1 + 28, y1 + 26], fill="#EF4444")
    draw.ellipse([x1 + 36, y1 + 16, x1 + 46, y1 + 26], fill="#F59E0B")
    draw.ellipse([x1 + 54, y1 + 16, x1 + 64, y1 + 26], fill="#10B981")

    # Title in header
    draw.text((x1 + 80, y1 + 12), title, font=get_font(16, bold=True), fill="#475569")

    # Inner screenshot
    if os.path.exists(screenshot_path):
        screen_im = Image.open(screenshot_path)
        avail_w = (x2 - x1) - 4
        avail_h = (y2 - y1) - h_h - 4
        resized = screen_im.resize((avail_w, avail_h), Image.Resampling.LANCZOS)
        img.paste(resized, (x1 + 2, y1 + h_h + 2))


# ==============================================================================
# SLIDE 01 : Accroche - Marc Dépassé par l'Improvisation (+ Vrai Dashboard)
# ==============================================================================
def generate_slide_01(output_path):
    img, draw = create_base_canvas(0, NUM_SLIDES)
    draw_speaker_header(img, draw, speaker="marc", quote="Je perds le contrôle de ma boîte : tout est éparpillé !", mood="stress")

    y_card = 295
    # Left: Real KoraDesk Dashboard Preview
    draw_real_screen_frame(img, draw, SCREEN_DASHBOARD, [70, y_card, 1200, 975], title="KoraDesk · Tableau de bord réel en direct")

    # Right: Pain Points & Challenge
    rx1, rx2 = 1230, SLIDE_WIDTH - 70
    draw_rounded_rect(draw, [rx1, y_card, rx2, 975], radius=16, fill="#FFFFFF", outline="#FCA5A5", width=2)

    draw_rounded_rect(draw, [rx1 + 25, y_card + 20, rx2 - 25, y_card + 65], radius=8, fill="#FEE2E2")
    draw.text((rx1 + 45, y_card + 30), "LE CONSTAT DES DIRIGEANTS", font=get_font(20, bold=True), fill="#991B1B")

    draw.text((rx1 + 25, y_card + 85), "3 Problèmes Majeurs :", font=get_font(28, bold=True), fill="#0F172A")

    points = [
        ("WhatsApp Partout", "Devis perdus, zéro image pro.", "#DC2626"),
        ("Tâches Oubliées", "Qui fait quoi ? Dossiers en panne.", "#D97706"),
        ("Heures Fantômes", "Salaires payés sans preuves.", "#7C2D12")
    ]
    py = y_card + 140
    for ptitle, pdesc, col in points:
        draw_rounded_rect(draw, [rx1 + 25, py, rx2 - 25, py + 110], radius=12, fill="#FEF2F2", outline="#FCA5A5", width=1)
        draw.text((rx1 + 40, py + 16), ptitle, font=get_font(24, bold=True), fill=col)
        draw.text((rx1 + 40, py + 56), pdesc, font=get_font(19, bold=False), fill="#334155")
        py += 125

    # Bottom CTA Box
    draw_rounded_rect(draw, [rx1 + 25, py + 15, rx2 - 25, 945], radius=10, fill="#123B70")
    draw.text((rx1 + 40, py + 34), "KORADESK RÉSOUT TOUT EN 1 CLIC", font=get_font(20, bold=True), fill="#FFFFFF")
    draw.text((rx1 + 40, py + 70), "Démonstration des modules réels >>", font=get_font(18, bold=False), fill="#93C5FD")

    img.save(output_path, quality=95)


# ==============================================================================
# SLIDE 02 : Problème 1 - Qui Fait Quoi ? (Marc)
# ==============================================================================
def generate_slide_02(output_path):
    img, draw = create_base_canvas(1, NUM_SLIDES)
    draw_speaker_header(img, draw, speaker="marc", quote="Qui fait quoi ? Personne ne sait dans l'équipe !", mood="stress")

    y_card = 295
    draw_rounded_rect(draw, [70, y_card, SLIDE_WIDTH - 70, 975], radius=18, fill="#FFFFFF", outline="#FCA5A5", width=2)

    # Danger Tag
    draw_rounded_rect(draw, [100, y_card + 35, 540, y_card + 85], radius=8, fill="#FEE2E2")
    draw.text((120, y_card + 47), "PROBLÈME N°1 : L'ABSENCE DE RESPONSABLE", font=get_font(20, bold=True), fill="#991B1B")

    # Big Punchline
    draw.text((100, y_card + 115), "« Je pensais que c'était l'autre collègue qui s'en occupait... »", font=get_font(38, bold=True), fill="#B91C1C")

    # 2 Comparison Columns
    col_w = 840
    # Left: Symptoms
    draw_rounded_rect(draw, [100, y_card + 190, 100 + col_w, y_card + 630], radius=14, fill="#FEF2F2", outline="#FCA5A5", width=2)
    draw.text((130, y_card + 220), "Ce qui se passe au quotidien :", font=get_font(26, bold=True), fill="#991B1B")

    symptoms = [
        "• Ordres oraux oubliés dans l'heure qui suit",
        "• Aucun suivi nominatif : le rejet de faute permanent",
        "• Dossiers clients bloqués pendant des semaines",
        "• Le chef d'entreprise obligé de tout contrôler lui-même"
    ]
    for idx, s in enumerate(symptoms):
        draw.text((130, y_card + 290 + idx * 75), s, font=get_font(24, bold=False), fill="#334155")

    # Right: Impact
    cx = 100 + col_w + 40
    draw_rounded_rect(draw, [cx, y_card + 190, cx + col_w, y_card + 630], radius=14, fill="#1E293B")
    draw.text((cx + 40, y_card + 220), "L'IMPACT SUR VOTRE BOÎTE :", font=get_font(24, bold=True), fill="#F87171")
    draw.text((cx + 40, y_card + 285), "Clients furieux qui partent", font=get_font(36, bold=True), fill="#FFFFFF")
    draw.text((cx + 40, y_card + 340), "Pénalités de retard sur chantiers", font=get_font(36, bold=True), fill="#FCA5A5")
    draw.text((cx + 40, y_card + 415), "Une charge mentale épuisante pour vous.", font=get_font(26, bold=False), fill="#E2E8F0")

    draw_rounded_rect(draw, [cx + 40, y_card + 510, cx + col_w - 40, y_card + 590], radius=10, fill="#DC2626")
    draw.text((cx + 65, y_card + 535), "Solution KoraDesk Réelle >> Écran suivant", font=get_font(24, bold=True), fill="#FFFFFF")

    img.save(output_path, quality=95)


# ==============================================================================
# SLIDE 03 : Solution 1 - Ticketing KoraDesk (Awa) (+ Vrai Tiroir Réel)
# ==============================================================================
def generate_slide_03(output_path):
    img, draw = create_base_canvas(2, NUM_SLIDES)
    draw_speaker_header(img, draw, speaker="awa", quote="Avec KoraDesk : 1 responsable unique par tâche en 1 clic !")

    y_card = 295
    # Left: Real Ticket Drawer Screenshot
    draw_real_screen_frame(img, draw, SCREEN_DRAWER, [70, y_card, 1200, 975], title="KoraDesk · Tiroir Latéral Réel (Sans Recharger)")

    # Right: Explanations
    rx1, rx2 = 1230, SLIDE_WIDTH - 70
    draw_rounded_rect(draw, [rx1, y_card, rx2, 975], radius=16, fill="#FFFFFF", outline="#BFDBFE", width=2)

    draw_rounded_rect(draw, [rx1 + 25, y_card + 20, rx2 - 25, y_card + 65], radius=8, fill="#EFF6FF")
    draw.text((rx1 + 45, y_card + 30), "MODULE 1 : ATTRIBUTION CLAIRE", font=get_font(20, bold=True), fill="#1D4ED8")

    draw.text((rx1 + 25, y_card + 90), "Zéro Malentendu :", font=get_font(28, bold=True), fill="#0F172A")

    benefits = [
        ("1 Responsable Unique", "Désigné nominativement avec alerte sur son téléphone.", "#123B70"),
        ("Priorités & Délais", "Basse, Normale, Haute ou Critique en un coup d'œil.", "#B91C1C"),
        ("Photos & Pièces Jointes", "Comptes-rendus et preuves directement liés au ticket.", "#15803D")
    ]
    by = y_card + 145
    for btitle, bdesc, bcol in benefits:
        draw_rounded_rect(draw, [rx1 + 25, by, rx2 - 25, by + 105], radius=12, fill="#F8FAFC", outline="#CBD5E1", width=1)
        draw.text((rx1 + 40, by + 16), btitle, font=get_font(24, bold=True), fill=bcol)
        draw.text((rx1 + 40, by + 56), bdesc, font=get_font(18, bold=False), fill="#334155")
        by += 122

    draw_rounded_rect(draw, [rx1 + 25, by + 15, rx2 - 25, 940], radius=10, fill="#15803D")
    draw.text((rx1 + 40, by + 34), "TRAÇABILITÉ TOTALE EN 1 CLIC", font=get_font(20, bold=True), fill="#FFFFFF")
    draw.text((rx1 + 40, by + 70), "Impossible d'oublier ou de perdre une consigne.", font=get_font(17, bold=False), fill="#BBF7D0")

    img.save(output_path, quality=95)


# ==============================================================================
# SLIDE 04 : Problème 2 - Les Heures & le Pointage (Marc)
# ==============================================================================
def generate_slide_04(output_path):
    img, draw = create_base_canvas(3, NUM_SLIDES)
    draw_speaker_header(img, draw, speaker="marc", quote="Et les heures ? Je paye des salaires à l'aveugle !", mood="stress")

    y_card = 295
    draw_rounded_rect(draw, [70, y_card, SLIDE_WIDTH - 70, 975], radius=18, fill="#FFFFFF", outline="#FCA5A5", width=2)

    draw_rounded_rect(draw, [100, y_card + 35, 550, y_card + 85], radius=8, fill="#FEE2E2")
    draw.text((120, y_card + 47), "PROBLÈME N°2 : HEURES FANTÔMES & RETARDS", font=get_font(20, bold=True), fill="#991B1B")

    draw.text((100, y_card + 115), "Retards du matin non justifiés & feuilles papier falsifiées :", font=get_font(34, bold=True), fill="#0F172A")

    cards = [
        ("Le Matin Sans Contrôle", "Arrivées tardives répétées sans justification. Vous payez des heures jamais travaillées.", "#DC2626"),
        ("Le Cahier Papier Raturé", "Fiches perdues, signatures arrangées entre collègues, zéro preuve juridique.", "#D97706"),
        ("Le Conflit de Fin de Mois", "Contestations sur les heures supplémentaires et litiges au moment de la paie.", "#7C2D12")
    ]
    cw = 560
    for i, (ctitle, cdesc, c_acc) in enumerate(cards):
        cx = 100 + i * (cw + 30)
        cy = y_card + 190
        draw_rounded_rect(draw, [cx, cy, cx + cw, cy + 290], radius=14, fill="#FEF2F2", outline="#FCA5A5", width=2)
        draw_rounded_rect(draw, [cx, cy, cx + cw, cy + 12], radius=6, fill=c_acc)
        draw.text((cx + 25, cy + 35), ctitle, font=get_font(26, bold=True), fill=c_acc)
        
        f_cdesc = get_font(22, bold=False)
        lines = wrap_text(cdesc, f_cdesc, cw - 50, draw)
        for l_idx, l in enumerate(lines):
            draw.text((cx + 25, cy + 105 + l_idx * 38), l, font=f_cdesc, fill="#334155")

    # Bottom Callout Box
    draw_rounded_rect(draw, [100, y_card + 510, SLIDE_WIDTH - 100, y_card + 630], radius=14, fill="#FFF7ED", outline="#FDBA74", width=2)
    draw.text((130, y_card + 535), "UN MANQUE À GAGNER DE PLUSIEURS MILLIONS DE FCFA PAR AN POUR VOTRE PME", font=get_font(24, bold=True), fill="#9A3412")
    draw.text((130, y_card + 575), "Voyez comment la badgeuse mobile de KoraDesk règle ce problème >>", font=get_font(22, bold=False), fill="#431407")

    img.save(output_path, quality=95)


# ==============================================================================
# SLIDE 05 : Solution 2 - Badgeuse Sarah (+ Vrai Journal Réel)
# ==============================================================================
def generate_slide_05(output_path):
    img, draw = create_base_canvas(4, NUM_SLIDES)
    draw_speaker_header(img, draw, speaker="sarah", quote="Je badge en 1 clic sur mon smartphone sur le chantier !")

    y_card = 295
    # Left: Real Journal / Timesheet Screenshot
    draw_real_screen_frame(img, draw, SCREEN_JOURNAL, [70, y_card, 1200, 975], title="KoraDesk · Pointage & Feuilles d'heures réelles")

    # Right: Explanations
    rx1, rx2 = 1230, SLIDE_WIDTH - 70
    draw_rounded_rect(draw, [rx1, y_card, rx2, 975], radius=16, fill="#FFFFFF", outline="#86EFAC", width=2)

    draw_rounded_rect(draw, [rx1 + 25, y_card + 20, rx2 - 25, y_card + 65], radius=8, fill="#F0FDF4")
    draw.text((rx1 + 45, y_card + 30), "MODULE 2 : BADGEUSE MOBILE", font=get_font(20, bold=True), fill="#15803D")

    draw.text((rx1 + 25, y_card + 90), "Horodatage Infalsifiable :", font=get_font(28, bold=True), fill="#0F172A")

    benefits = [
        ("Arrivée / Départ en 1 Clic", "Pointage instantané sur smartphone, zéro cahier papier.", "#15803D"),
        ("Ventilation par Projet", "Sachez exactement combien d'heures sont passées par chantier.", "#1E40AF"),
        ("Export Paie Excel / CSV", "Générez la feuille mensuelle en 1 seconde sans contestation.", "#0F172A")
    ]
    by = y_card + 145
    for btitle, bdesc, bcol in benefits:
        draw_rounded_rect(draw, [rx1 + 25, by, rx2 - 25, by + 105], radius=12, fill="#F0FDF4", outline="#86EFAC", width=1)
        draw.text((rx1 + 40, by + 16), btitle, font=get_font(24, bold=True), fill=bcol)
        draw.text((rx1 + 40, by + 56), bdesc, font=get_font(18, bold=False), fill="#334155")
        by += 122

    draw_rounded_rect(draw, [rx1 + 25, by + 15, rx2 - 25, 940], radius=10, fill="#123B70")
    draw.text((rx1 + 40, by + 34), "ZÉRO CONTESTATION DE PAIE", font=get_font(20, bold=True), fill="#FFFFFF")
    draw.text((rx1 + 40, by + 70), "Chaque minute payée est une minute justifiée.", font=get_font(17, bold=False), fill="#93C5FD")

    img.save(output_path, quality=95)


# ==============================================================================
# SLIDE 06 : Problème 3 - Le Calvaire WhatsApp (Marc)
# ==============================================================================
def generate_slide_06(output_path):
    img, draw = create_base_canvas(5, NUM_SLIDES)
    draw_speaker_header(img, draw, speaker="marc", quote="Le travail sur WhatsApp, c'est devenu l'enfer...", mood="stress")

    y_card = 295
    draw_rounded_rect(draw, [70, y_card, SLIDE_WIDTH - 70, 975], radius=18, fill="#FFFFFF", outline="#FCA5A5", width=2)

    draw_rounded_rect(draw, [100, y_card + 35, 590, y_card + 85], radius=8, fill="#FEE2E2")
    draw.text((120, y_card + 47), "PROBLÈME N°3 : CONFUSION VIE PRIVÉE / TRAVAIL", font=get_font(20, bold=True), fill="#991B1B")

    draw.text((100, y_card + 115), "Vos devis et photos de chantier se perdent dans des groupes géants :", font=get_font(32, bold=True), fill="#0F172A")

    cards = [
        ("Informations Égarées", "Un devis envoyé il y a 3 semaines ? Impossible à retrouver dans le flot des messages.", "#DC2626"),
        ("Zéro Confidentialité", "Discussions professionnelles mélangées avec des vidéos et conversations personnelles.", "#D97706"),
        ("Perte Totale de Données", "Si un salarié s'en va, tous ses échanges et contacts partent avec son téléphone !", "#7C2D12")
    ]
    cw = 560
    for i, (ctitle, cdesc, c_acc) in enumerate(cards):
        cx = 100 + i * (cw + 30)
        cy = y_card + 190
        draw_rounded_rect(draw, [cx, cy, cx + cw, cy + 290], radius=14, fill="#FEF2F2", outline="#FCA5A5", width=2)
        draw_rounded_rect(draw, [cx, cy, cx + cw, cy + 12], radius=6, fill=c_acc)
        draw.text((cx + 25, cy + 35), ctitle, font=get_font(26, bold=True), fill=c_acc)
        
        f_cdesc = get_font(22, bold=False)
        lines = wrap_text(cdesc, f_cdesc, cw - 50, draw)
        for l_idx, l in enumerate(lines):
            draw.text((cx + 25, cy + 105 + l_idx * 38), l, font=f_cdesc, fill="#334155")

    # Bottom Impact
    draw_rounded_rect(draw, [100, y_card + 510, SLIDE_WIDTH - 100, y_card + 630], radius=14, fill="#1E293B")
    draw.text((130, y_card + 535), "UN RISQUE MAJEUR POUR LE PATRIMOINE DE VOTRE ENTREPRISE", font=get_font(24, bold=True), fill="#F87171")
    draw.text((130, y_card + 575), "Découvrez la messagerie d'équipe sécurisée de KoraDesk >>", font=get_font(22, bold=False), fill="#E2E8F0")

    img.save(output_path, quality=95)


# ==============================================================================
# SLIDE 07 : Solution 3 - Messagerie Pro (+ Vraie Messagerie Réelle)
# ==============================================================================
def generate_slide_07(output_path):
    img, draw = create_base_canvas(6, NUM_SLIDES)
    draw_speaker_header(img, draw, speaker="awa", quote="Canaux d'équipe privés : vos données restent chez vous !")

    y_card = 295
    # Left: Real Messagerie Screenshot
    draw_real_screen_frame(img, draw, SCREEN_MESSAGERIE, [70, y_card, 1200, 975], title="KoraDesk · Messagerie d'Équipe Style Teams Réelle")

    # Right: Explanations
    rx1, rx2 = 1230, SLIDE_WIDTH - 70
    draw_rounded_rect(draw, [rx1, y_card, rx2, 975], radius=16, fill="#FFFFFF", outline="#C7D2FE", width=2)

    draw_rounded_rect(draw, [rx1 + 25, y_card + 20, rx2 - 25, y_card + 65], radius=8, fill="#EEF2FF")
    draw.text((rx1 + 45, y_card + 30), "MODULE 3 : CHAT SÉCURISÉ PRO", font=get_font(20, bold=True), fill="#4338CA")

    draw.text((rx1 + 25, y_card + 90), "Fini WhatsApp Pro :", font=get_font(28, bold=True), fill="#0F172A")

    benefits = [
        ("Salons par Projet", "Canaux dédiés par équipe ou chantier pour échanger au propre.", "#4338CA"),
        ("Propriété de l'Entreprise", "Même si un employé part, les fichiers et devis restent chez vous.", "#15803D"),
        ("Statuts en Direct", "En ligne, Occupé, Déconnecté : vos équipes restent joignables.", "#1E40AF")
    ]
    by = y_card + 145
    for btitle, bdesc, bcol in benefits:
        draw_rounded_rect(draw, [rx1 + 25, by, rx2 - 25, by + 105], radius=12, fill="#F8FAFC", outline="#C7D2FE", width=1)
        draw.text((rx1 + 40, by + 16), btitle, font=get_font(24, bold=True), fill=bcol)
        draw.text((rx1 + 40, by + 56), bdesc, font=get_font(18, bold=False), fill="#334155")
        by += 122

    draw_rounded_rect(draw, [rx1 + 25, by + 15, rx2 - 25, 940], radius=10, fill="#4338CA")
    draw.text((rx1 + 40, by + 34), "SÉCURITÉ & CONFIDENTIALITÉ", font=get_font(20, bold=True), fill="#FFFFFF")
    draw.text((rx1 + 40, by + 70), "Vos secrets d'affaires sont enfin protégés.", font=get_font(17, bold=False), fill="#C7D2FE")

    img.save(output_path, quality=95)


# ==============================================================================
# SLIDE 08 : Problème 4 - Projets Sans Visibilité (Marc)
# ==============================================================================
def generate_slide_08(output_path):
    img, draw = create_base_canvas(7, NUM_SLIDES)
    draw_speaker_header(img, draw, speaker="marc", quote="Les clients m'appellent 10 fois par jour...", mood="stress")

    y_card = 295
    draw_rounded_rect(draw, [70, y_card, SLIDE_WIDTH - 70, 975], radius=18, fill="#FFFFFF", outline="#FCA5A5", width=2)

    draw_rounded_rect(draw, [100, y_card + 35, 590, y_card + 85], radius=8, fill="#FEE2E2")
    draw.text((120, y_card + 47), "PROBLÈME N°4 : ZÉRO VISIBILITÉ EN TEMPS RÉEL", font=get_font(20, bold=True), fill="#991B1B")

    draw.text((100, y_card + 115), "Impossible de savoir en un coup d'œil où en est chaque dossier :", font=get_font(32, bold=True), fill="#0F172A")

    cards = [
        ("Le Patron Débordé", "Passer 2 heures par jour au téléphone pour demander « Ça en est où ? ».", "#DC2626"),
        ("Les Délais Explosés", "Découvrir au dernier moment qu'un chantier a pris 2 semaines de retard.", "#D97706"),
        ("Des Clients Inquiets", "Clients stressés qui doutent de votre professionnalisme et de votre organisation.", "#7C2D12")
    ]
    cw = 560
    for i, (ctitle, cdesc, c_acc) in enumerate(cards):
        cx = 100 + i * (cw + 30)
        cy = y_card + 190
        draw_rounded_rect(draw, [cx, cy, cx + cw, cy + 290], radius=14, fill="#FEF2F2", outline="#FCA5A5", width=2)
        draw_rounded_rect(draw, [cx, cy, cx + cw, cy + 12], radius=6, fill=c_acc)
        draw.text((cx + 25, cy + 35), ctitle, font=get_font(26, bold=True), fill=c_acc)
        
        f_cdesc = get_font(22, bold=False)
        lines = wrap_text(cdesc, f_cdesc, cw - 50, draw)
        for l_idx, l in enumerate(lines):
            draw.text((cx + 25, cy + 105 + l_idx * 38), l, font=f_cdesc, fill="#334155")

    draw_rounded_rect(draw, [100, y_card + 510, SLIDE_WIDTH - 100, y_card + 630], radius=14, fill="#FFF7ED", outline="#FDBA74", width=2)
    draw.text((130, y_card + 535), "REPRENEZ UNE VISION PANORAMIQUE SUR TOUS VOS CHANTIERS", font=get_font(24, bold=True), fill="#9A3412")
    draw.text((130, y_card + 575), "La vue Kanban interactive réelle de KoraDesk >>", font=get_font(22, bold=False), fill="#431407")

    img.save(output_path, quality=95)


# ==============================================================================
# SLIDE 09 : Solution 4 - Board Kanban (+ Vrai Board Réel)
# ==============================================================================
def generate_slide_09(output_path):
    img, draw = create_base_canvas(8, NUM_SLIDES)
    draw_speaker_header(img, draw, speaker="awa", quote="Suivi Kanban en direct & Visibilité immédiate !")

    y_card = 295
    # Left: Real Board Screenshot
    draw_real_screen_frame(img, draw, SCREEN_BOARD, [70, y_card, 1200, 975], title="KoraDesk · Tableau Kanban Glisser-Déposer Réel")

    # Right: Explanations
    rx1, rx2 = 1230, SLIDE_WIDTH - 70
    draw_rounded_rect(draw, [rx1, y_card, rx2, 975], radius=16, fill="#FFFFFF", outline="#93C5FD", width=2)

    draw_rounded_rect(draw, [rx1 + 25, y_card + 20, rx2 - 25, y_card + 65], radius=8, fill="#EFF6FF")
    draw.text((rx1 + 45, y_card + 30), "MODULE 4 : VUE KANBAN VISUELLE", font=get_font(20, bold=True), fill="#1D4ED8")

    draw.text((rx1 + 25, y_card + 90), "Pilotage à 360° :", font=get_font(28, bold=True), fill="#0F172A")

    benefits = [
        ("Glisser-Déposer en Direct", "Déplacez les tickets de « À traiter » vers « En cours » et « Résolu ».", "#123B70"),
        ("Compteurs Automatiques", "Visualisez instantanément le nombre de dossiers ouverts et clôturés.", "#1E40AF"),
        ("Sérénité Pour le Patron", "En 2 secondes le matin, vous savez où en est chaque chantier.", "#15803D")
    ]
    by = y_card + 145
    for btitle, bdesc, bcol in benefits:
        draw_rounded_rect(draw, [rx1 + 25, by, rx2 - 25, by + 105], radius=12, fill="#F8FAFC", outline="#CBD5E1", width=1)
        draw.text((rx1 + 40, by + 16), btitle, font=get_font(24, bold=True), fill=bcol)
        draw.text((rx1 + 40, by + 56), bdesc, font=get_font(18, bold=False), fill="#334155")
        by += 122

    draw_rounded_rect(draw, [rx1 + 25, by + 15, rx2 - 25, 940], radius=10, fill="#123B70")
    draw.text((rx1 + 40, by + 34), "FINI LES APPELS DE PANIQUE", font=get_font(20, bold=True), fill="#FFFFFF")
    draw.text((rx1 + 40, by + 70), "Votre entreprise fonctionne comme une montre suisse.", font=get_font(17, bold=False), fill="#93C5FD")

    img.save(output_path, quality=95)


# ==============================================================================
# SLIDE 10 : Problème 5 - Rentabilité & Chantiers à Perte (Marc)
# ==============================================================================
def generate_slide_10(output_path):
    img, draw = create_base_canvas(9, NUM_SLIDES)
    draw_speaker_header(img, draw, speaker="marc", quote="À la fin du mois, mes chantiers sont-ils vraiment rentables ?", mood="stress")

    y_card = 295
    draw_rounded_rect(draw, [70, y_card, SLIDE_WIDTH - 70, 975], radius=18, fill="#FFFFFF", outline="#FCA5A5", width=2)

    draw_rounded_rect(draw, [100, y_card + 35, 590, y_card + 85], radius=8, fill="#FEE2E2")
    draw.text((120, y_card + 47), "PROBLÈME N°5 : L'HÉMORRAGIE FINANCIÈRE INVISIBLE", font=get_font(20, bold=True), fill="#991B1B")

    draw.text((100, y_card + 115), "Travailler dur tout le mois pour découvrir qu'on est à perte :", font=get_font(32, bold=True), fill="#0F172A")

    cards = [
        ("Heures Non Facturées", "Des dizaines d'heures d'intervention passées sur le terrain jamais réclamées aux clients.", "#DC2626"),
        ("Facturation à l'Aveugle", "Des devis au forfait qui vous font perdre de l'argent sans que vous le sachiez.", "#D97706"),
        ("Marges Qui Fondent", "Chiffre d'affaires en hausse, mais compte en banque vide en fin d'exercice.", "#7C2D12")
    ]
    cw = 560
    for i, (ctitle, cdesc, c_acc) in enumerate(cards):
        cx = 100 + i * (cw + 30)
        cy = y_card + 190
        draw_rounded_rect(draw, [cx, cy, cx + cw, cy + 290], radius=14, fill="#FEF2F2", outline="#FCA5A5", width=2)
        draw_rounded_rect(draw, [cx, cy, cx + cw, cy + 12], radius=6, fill=c_acc)
        draw.text((cx + 25, cy + 35), ctitle, font=get_font(26, bold=True), fill=c_acc)
        
        f_cdesc = get_font(22, bold=False)
        lines = wrap_text(cdesc, f_cdesc, cw - 50, draw)
        for l_idx, l in enumerate(lines):
            draw.text((cx + 25, cy + 105 + l_idx * 38), l, font=f_cdesc, fill="#334155")

    draw_rounded_rect(draw, [100, y_card + 510, SLIDE_WIDTH - 100, y_card + 630], radius=14, fill="#1E293B")
    draw.text((130, y_card + 535), "NE LAISSEZ PLUS VOS BÉNÉFICES S'ÉVAPORER DANS L'IMPRÉCISION", font=get_font(24, bold=True), fill="#F87171")
    draw.text((130, y_card + 575), "Comment KoraDesk suit vos projets et jalons avec précision >>", font=get_font(22, bold=False), fill="#E2E8F0")

    img.save(output_path, quality=95)


# ==============================================================================
# SLIDE 11 : Solution 5 - Projets & Jalons (+ Vrais Projets Réels)
# ==============================================================================
def generate_slide_011(output_path):
    img, draw = create_base_canvas(10, NUM_SLIDES)
    draw_speaker_header(img, draw, speaker="awa", quote="Chaque projet a ses jalons validés et ses heures comptabilisées !")

    y_card = 295
    # Left: Real Projets Screenshot
    draw_real_screen_frame(img, draw, SCREEN_PROJETS, [70, y_card, 1200, 975], title="KoraDesk · Gestion Réelle des Projets & Jalons")

    # Right: Explanations
    rx1, rx2 = 1230, SLIDE_WIDTH - 70
    draw_rounded_rect(draw, [rx1, y_card, rx2, 975], radius=16, fill="#FFFFFF", outline="#86EFAC", width=2)

    draw_rounded_rect(draw, [rx1 + 25, y_card + 20, rx2 - 25, y_card + 65], radius=8, fill="#F0FDF4")
    draw.text((rx1 + 45, y_card + 30), "MODULE 5 : PROJETS & JALONS", font=get_font(20, bold=True), fill="#15803D")

    draw.text((rx1 + 25, y_card + 90), "Maîtrise Complète :", font=get_font(28, bold=True), fill="#0F172A")

    benefits = [
        ("Jalons Datés & Validés", "Suivez l'avancement en % de chaque chantier ou contrat.", "#15803D"),
        ("Heures Imputées au Projet", "Toutes les interventions terrain sont rattachées au projet.", "#1E40AF"),
        ("Rentabilité Sans Surprise", "Comparez le temps prévu et le temps réel pour garantir vos marges.", "#0F172A")
    ]
    by = y_card + 145
    for btitle, bdesc, bcol in benefits:
        draw_rounded_rect(draw, [rx1 + 25, by, rx2 - 25, by + 105], radius=12, fill="#F0FDF4", outline="#86EFAC", width=1)
        draw.text((rx1 + 40, by + 16), btitle, font=get_font(24, bold=True), fill=bcol)
        draw.text((rx1 + 40, by + 56), bdesc, font=get_font(18, bold=False), fill="#334155")
        by += 122

    draw_rounded_rect(draw, [rx1 + 25, by + 15, rx2 - 25, 940], radius=10, fill="#15803D")
    draw.text((rx1 + 40, by + 34), "ZÉRO TRAVAIL À PERTE", font=get_font(20, bold=True), fill="#FFFFFF")
    draw.text((rx1 + 40, by + 70), "Facturez au juste prix et sécurisez vos bénéfices.", font=get_font(17, bold=False), fill="#BBF7D0")

    img.save(output_path, quality=95)


# ==============================================================================
# SLIDE 12 : Tarifs Transparents & Rentabilité Immédiate (Awa)
# ==============================================================================
def generate_slide_12(output_path):
    img, draw = create_base_canvas(11, NUM_SLIDES)
    draw_speaker_header(img, draw, speaker="awa", quote="Une formule ultra-accessible, rentabilisée dès le 1er mois !")

    y_card = 295
    draw_rounded_rect(draw, [70, y_card, SLIDE_WIDTH - 70, 975], radius=18, fill="#FFFFFF", outline="#CBD5E1", width=2)

    plans = [
        ("FORFAIT MENSUEL", "13 000 FCFA", "/ mois", "Sans engagement de durée",
         "• Toutes fonctionnalités incluses\n• Pointage & Ticketing complet\n• Messagerie d'équipe sécurisée\n• Idéal pour tester sans contrainte",
         "#FFFFFF", "#123B70", "#CBD5E1", False),

        ("FORFAIT ANNUEL (Le Plus Choisi)", "143 000 FCFA", "/ an", "11 MOIS PAYÉS = 1 MOIS TOTALEMENT OFFERT !",
         "• 1 MOIS OFFERT (Économie 13 000 F)\n• Déploiement & Formation inclus\n• Support prioritaire 7j/7 par téléphone\n• La sérénité pour votre budget",
         "#123B70", "#FFFFFF", "#FFB09B", True),

        ("LICENCE À VIE (Définitif)", "393 000 FCFA", "paiement unique", "Accès perpétuel sans abonnement",
         "• Zéro redevance mensuelle future\n• Accès définitif pour votre structure\n• Mises à jour offertes à vie\n• Propriété intégrale du logiciel",
         "#FFFFFF", "#123B70", "#CBD5E1", False)
    ]

    card_w = 560
    card_h = 510
    start_y = y_card + 35

    for i, (pname, pprice, pperiod, ptag, pdesc, pbg, ptext, pborder, is_feat) in enumerate(plans):
        cx = 100 + i * (card_w + 30)
        draw_rounded_rect(draw, [cx, start_y, cx + card_w, start_y + card_h], radius=16, fill=pbg, outline=pborder, width=3 if is_feat else 1)

        # Tag
        f_ptag = get_font(16, bold=True)
        tag_bg = "#FFB09B" if is_feat else "#EFF6FF"
        tag_fg = "#123B70"
        draw_rounded_rect(draw, [cx + 25, start_y + 25, cx + card_w - 25, start_y + 65], radius=6, fill=tag_bg)
        draw.text((cx + 35, start_y + 34), ptag, font=f_ptag, fill=tag_fg)

        # Name
        draw.text((cx + 25, start_y + 85), pname, font=get_font(24, bold=True), fill=ptext)

        # Price in HUGE font
        draw.text((cx + 25, start_y + 130), pprice, font=get_font(44, bold=True), fill="#FB785C" if is_feat else "#123B70")
        draw.text((cx + 25, start_y + 190), pperiod, font=get_font(20, bold=False), fill="#94A3B8" if is_feat else "#64748B")

        # Features
        fy = start_y + 245
        for line in pdesc.split("\n"):
            draw.text((cx + 25, fy), line, font=get_font(21, bold=False), fill="#E2E8F0" if is_feat else "#334155")
            fy += 48

    # Payment footer
    draw_rounded_rect(draw, [100, y_card + 565, SLIDE_WIDTH - 100, y_card + 635], radius=10, fill="#F8FAFC", outline="#CBD5E1", width=1)
    draw.text((130, y_card + 588), "Paiement Mobile Money (Wave, Orange, MTN, Moov) & Virement Bancaire · Facture normalisée délivrée.", font=get_font(22, bold=True), fill="#123B70")

    img.save(output_path, quality=95)


# ==============================================================================
# SLIDE 13 : Appel à l'Action & Démo Gratuite (Marc & Awa)
# ==============================================================================
def generate_slide_13(output_path):
    img, draw = create_base_canvas(12, NUM_SLIDES)
    draw_speaker_header(img, draw, speaker="marc", quote="C'est exactement ce qu'il nous faut ! Comment on commence ?", mood="solution")

    y_card = 295
    # Big Central Contact Card
    draw_rounded_rect(draw, [70, y_card, SLIDE_WIDTH - 70, y_card + 440], radius=20, fill="#0284C7", outline="#BAE6FD", width=4)

    draw.text((120, y_card + 35), "DÉMONSTRATION GRATUITE & MISE EN SERVICE IMMÉDIATE :", font=get_font(22, bold=True), fill="#E0F2FE")

    # WhatsApp & Email
    draw.text((120, y_card + 95), "WhatsApp & Support Commercial :", font=get_font(20, bold=False), fill="#E0F2FE")
    draw.text((120, y_card + 135), "WhatsApp : 07 01 00 68 53", font=get_font(48, bold=True), fill="#FFFFFF")
    draw.text((120, y_card + 205), "Email : koradesksupport@gmail.com", font=get_font(26, bold=True), fill="#E0F2FE")
    draw.text((120, y_card + 255), "Mise en service en 24h chrono partout en Côte d'Ivoire & en Afrique", font=get_font(22, bold=True), fill="#86EFAC")

    # CTA Button
    draw_rounded_rect(draw, [120, y_card + 345, 880, y_card + 415], radius=10, fill="#FB785C")
    draw.text((150, y_card + 365), "DÉPLOIEMENT & FORMATION INCLUS EN 24 HEURES", font=get_font(24, bold=True), fill="#FFFFFF")

    # Legal Entity Box
    draw_rounded_rect(draw, [70, y_card + 465, SLIDE_WIDTH - 70, 975], radius=16, fill="#FFFFFF", outline="#CBD5E1", width=2)
    draw.text((100, y_card + 490), "ÉDITEUR OFFICIEL DE LA SUITE LOGICIELLE KORADESK :", font=get_font(18, bold=True), fill="#64748B")

    draw.text((100, y_card + 525), "COMMIT SOLUTIONS SARL", font=get_font(30, bold=True), fill="#123B70")
    draw.text((580, y_card + 532), "Abidjan, Cocody Riviera Palmeraie, Immeuble WALEBO 1", font=get_font(22, bold=True), fill="#1E293B")

    draw.text((100, y_card + 580), "RCCM : CI-ABJ-03-2025-B12-04573 · IDU : CI-2025-0041550 A", font=get_font(18, bold=False), fill="#475569")
    draw.text((100, y_card + 620), "Intervention sur site partout en Côte d'Ivoire & déploiement à distance dans toute l'Afrique.", font=get_font(20, bold=True), fill="#15803D")

    img.save(output_path, quality=95)


# ==============================================================================
# AUDIO & VIDEO COMPILATION
# ==============================================================================
def generate_slides():
    print(f"Generating 13 slides with real interface screenshots (duration: {SLIDE_DURATION}s/slide)...")
    generators = [
        generate_slide_01,
        generate_slide_02,
        generate_slide_03,
        generate_slide_04,
        generate_slide_05,
        generate_slide_06,
        generate_slide_07,
        generate_slide_08,
        generate_slide_09,
        generate_slide_10,
        generate_slide_011,
        generate_slide_12,
        generate_slide_13,
    ]
    slide_paths = []
    for idx, gen in enumerate(generators):
        path = os.path.join(OUTPUT_DIR, f"slide_{idx:02d}.png")
        gen(path)
        slide_paths.append(path)
        print(f"Slide {idx + 1:02d}/{NUM_SLIDES} generated: {path}")
    return slide_paths

def generate_corporate_audio(audio_path, duration=TOTAL_DURATION, sample_rate=44100):
    """
    Synthesizes a pleasant corporate background track matching 13 slides x 6.5s = 84.5s
    Progression: D -> A -> Bm -> G -> D -> A -> Bm -> G -> Em -> A -> G -> A -> D (Resolution)
    """
    print(f"Synthesizing corporate background music ({duration}s)...")
    total_samples = int(duration * sample_rate)

    left_channel = np.zeros(total_samples, dtype=np.float32)
    right_channel = np.zeros(total_samples, dtype=np.float32)

    chords = [
        {"root": 73.42, "notes": [146.83, 185.00, 220.00, 293.66, 370.00]},  # 1: D
        {"root": 55.00, "notes": [110.00, 138.59, 164.81, 220.00, 277.18]},  # 2: A
        {"root": 61.74, "notes": [123.47, 146.83, 185.00, 246.94, 293.66]},  # 3: Bm
        {"root": 49.00, "notes": [98.00, 123.47, 146.83, 196.00, 246.94]},   # 4: G
        {"root": 73.42, "notes": [146.83, 185.00, 220.00, 293.66, 370.00]},  # 5: D
        {"root": 55.00, "notes": [110.00, 138.59, 164.81, 220.00, 277.18]},  # 6: A
        {"root": 61.74, "notes": [123.47, 146.83, 185.00, 246.94, 293.66]},  # 7: Bm
        {"root": 49.00, "notes": [98.00, 123.47, 146.83, 196.00, 246.94]},   # 8: G
        {"root": 41.20, "notes": [82.41, 123.47, 164.81, 196.00, 246.94]},   # 9: Em
        {"root": 55.00, "notes": [110.00, 138.59, 164.81, 220.00, 277.18]},  # 10: A
        {"root": 49.00, "notes": [98.00, 123.47, 146.83, 196.00, 246.94]},   # 11: G
        {"root": 55.00, "notes": [110.00, 138.59, 164.81, 220.00, 277.18]},  # 12: A
        {"root": 73.42, "notes": [146.83, 185.00, 220.00, 293.66, 440.00, 587.33]}  # 13: D (Resolution)
    ]

    chord_len = SLIDE_DURATION  # 6.5s
    samples_per_chord = int(chord_len * sample_rate)

    for i, chord in enumerate(chords):
        c_start = i * samples_per_chord
        c_end = min((i + 1) * samples_per_chord, total_samples)
        c_samples = c_end - c_start
        c_t = np.linspace(0, chord_len, c_samples, endpoint=False)

        # 1. Warm Sub Bass
        bass_freq = chord["root"]
        bass = 0.35 * np.sin(2 * np.pi * bass_freq * c_t)
        bass += 0.15 * np.sin(2 * np.pi * (bass_freq * 2) * c_t)

        # 2. Rich Lush Pad
        pad_l = np.zeros(c_samples, dtype=np.float32)
        pad_r = np.zeros(c_samples, dtype=np.float32)

        for n_idx, freq in enumerate(chord["notes"]):
            detune = 1.002
            tone1 = np.sin(2 * np.pi * freq * c_t)
            tone2 = np.sin(2 * np.pi * (freq * detune) * c_t)
            pan = (n_idx / max(len(chord["notes"]) - 1, 1)) * 0.8 - 0.4
            l_gain = math.sqrt(0.5 * (1.0 - pan))
            r_gain = math.sqrt(0.5 * (1.0 + pan))
            pad_l += (tone1 * 0.6 + tone2 * 0.4) * (0.07 / len(chord["notes"])) * l_gain
            pad_r += (tone2 * 0.6 + tone1 * 0.4) * (0.07 / len(chord["notes"])) * r_gain

        pad_env = np.ones(c_samples, dtype=np.float32)
        p_attack = int(0.8 * sample_rate)
        p_release = int(0.8 * sample_rate)
        pad_env[:p_attack] = np.linspace(0.4, 1, p_attack)
        pad_env[-p_release:] = np.linspace(1, 0.4, p_release)

        pad_l *= pad_env
        pad_r *= pad_env

        # 3. Soft Acoustic Guitar Plucks
        pluck_l = np.zeros(c_samples, dtype=np.float32)
        pluck_r = np.zeros(c_samples, dtype=np.float32)

        pluck_times = [0.0, 0.8, 1.6, 2.4, 3.2, 4.0, 4.8, 5.6]
        for pt_idx, pt in enumerate(pluck_times):
            p_start_sample = int(pt * sample_rate)
            if p_start_sample < c_samples:
                p_len = min(int(1.2 * sample_rate), c_samples - p_start_sample)
                p_t = np.linspace(0, p_len / sample_rate, p_len, endpoint=False)

                note_freq = chord["notes"][(pt_idx * 2) % len(chord["notes"])] * 2
                single_pluck = np.sin(2 * np.pi * note_freq * p_t)
                single_pluck += 0.3 * np.sin(2 * np.pi * (note_freq * 2) * p_t)
                decay_rate = 3.2
                single_pluck *= np.exp(-decay_rate * p_t) * 0.13

                pan = 0.25 if pt_idx % 2 == 0 else -0.25
                l_g = math.sqrt(0.5 * (1.0 - pan))
                r_g = math.sqrt(0.5 * (1.0 + pan))

                pluck_l[p_start_sample:p_start_sample + p_len] += single_pluck * l_g
                pluck_r[p_start_sample:p_start_sample + p_len] += single_pluck * r_g

        # Combine
        left_channel[c_start:c_end] += bass * 0.6 + pad_l + pluck_l
        right_channel[c_start:c_end] += bass * 0.6 + pad_r + pluck_r

    # Master Fade In & Fade Out
    fade_in_len = int(1.2 * sample_rate)
    fade_out_len = int(3.0 * sample_rate)
    left_channel[:fade_in_len] *= np.linspace(0, 1, fade_in_len)
    right_channel[:fade_in_len] *= np.linspace(0, 1, fade_in_len)
    left_channel[-fade_out_len:] *= np.linspace(1, 0, fade_out_len)
    right_channel[-fade_out_len:] *= np.linspace(1, 0, fade_out_len)

    # Normalize to -1 dB
    max_peak = max(np.max(np.abs(left_channel)), np.max(np.abs(right_channel)))
    if max_peak > 0:
        target_peak = 0.88
        left_channel = (left_channel / max_peak) * target_peak
        right_channel = (right_channel / max_peak) * target_peak

    left_int16 = (left_channel * 32767).astype(np.int16)
    right_int16 = (right_channel * 32767).astype(np.int16)

    stereo = np.empty((total_samples * 2,), dtype=np.int16)
    stereo[0::2] = left_int16
    stereo[1::2] = right_int16

    with wave.open(audio_path, "wb") as wav_file:
        wav_file.setnchannels(2)
        wav_file.setsampwidth(2)
        wav_file.setframerate(sample_rate)
        wav_file.writeframes(stereo.tobytes())

    print(f"Audio file created: {audio_path} ({os.path.getsize(audio_path)} bytes)")

def encode_video(slide_paths, audio_path, output_mp4):
    """Encodes slides and audio into MP4 using ffmpeg via Docker"""
    concat_file = os.path.join(OUTPUT_DIR, "concat.txt")
    with open(concat_file, "w") as f:
        for p in slide_paths:
            f.write(f"file '{p}'\n")
            f.write(f"duration {SLIDE_DURATION}\n")
        f.write(f"file '{slide_paths[-1]}'\n")

    cmd = [
        "docker", "run", "--rm",
        "-v", f"{OUTPUT_DIR}:{OUTPUT_DIR}",
        "-w", OUTPUT_DIR,
        "alpine:latest",
        "sh", "-c",
        f"apk add --no-cache ffmpeg >/dev/null 2>&1 && "
        f"ffmpeg -y -f concat -safe 0 -i {concat_file} -i {audio_path} "
        f"-c:v libx264 -pix_fmt yuv420p -r 25 -c:a aac -b:a 192k -shortest {output_mp4}"
    ]

    print("Encoding video with Docker ffmpeg...")
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        print(f"FFmpeg error: {res.stderr}")
        raise RuntimeError("Video encoding failed")

    print(f"Video encoded successfully: {output_mp4} ({os.path.getsize(output_mp4)} bytes)")

def main():
    print("=== Generating KoraDesk Video with Real UI Screenshots & Relaxed Pacing ===")
    slide_paths = generate_slides()
    audio_path = os.path.join(OUTPUT_DIR, "koradesk_promo_audio.wav")
    generate_corporate_audio(audio_path, duration=TOTAL_DURATION)

    output_mp4 = os.path.join(OUTPUT_DIR, "koradesk-presentation-entreprises.mp4")
    encode_video(slide_paths, audio_path, output_mp4)

    # Copy to web directory and root directory
    web_dest = "/Users/x/development/koradesk/web/koradesk-presentation-entreprises.mp4"
    shutil.copyfile(output_mp4, web_dest)
    print(f"Copied video to {web_dest}")

    root_dest = "/Users/x/development/koradesk/koradesk-presentation-entreprises.mp4"
    shutil.copyfile(output_mp4, root_dest)
    print(f"Copied video to {root_dest}")

    artifact_dest = "/Users/x/.gemini/antigravity/brain/b9c57c4c-22d1-4329-ad58-735381d12cd1/koradesk-presentation-entreprises.mp4"
    shutil.copyfile(output_mp4, artifact_dest)
    print(f"Copied video to {artifact_dest}")

    # Copy into running docker web container
    try:
        subprocess.run(["docker", "cp", output_mp4, "koradesk-web-1:/usr/share/nginx/html/koradesk-presentation-entreprises.mp4"], check=True)
        print("Updated running web container with new video")
    except Exception as e:
        print(f"Note: Could not copy to running container: {e}")

    print("=== Generation Completed Successfully ===")

if __name__ == "__main__":
    main()
