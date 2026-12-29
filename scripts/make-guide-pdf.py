"""Guida PDF Copilot Credits Monitor, layout 60s Tech (fondo scuro, ciano/fucsia).
Nessuna risorsa esterna: font Helvetica incorporati, immagini locali del repo."""
import os
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib.colors import HexColor, white
from reportlab.platypus import (BaseDocTemplate, PageTemplate, Frame, Paragraph,
                                Spacer, Image, PageBreak, Table, TableStyle,
                                KeepTogether, HRFlowable)
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.enums import TA_LEFT
from PIL import Image as PILImage

base = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
out = os.path.join(base, 'docs/guida-copilot-credits-monitor.pdf')
W, H = A4
BG = HexColor('#050b12'); TEAL = HexColor('#07303a'); CYAN = HexColor('#22d3ee')
FUCHSIA = HexColor('#e879f9'); MUTED = HexColor('#a8bfd0'); CARD = HexColor('#0b1a26')
LINE = HexColor('#164e63'); AMBER = HexColor('#fbbf24'); GREEN = HexColor('#34d399')

def st(n, s, c=white, b=False, lead=None, after=6):
    return ParagraphStyle(n, fontName='Helvetica-Bold' if b else 'Helvetica',
                          fontSize=s, leading=lead or s*1.5, textColor=c,
                          spaceAfter=after, alignment=TA_LEFT)
KICK = st('kick', 10, CYAN, True, after=8)
H1 = st('h1', 34, white, True, 40, 10)
H2 = st('h2', 21, white, True, 26, 10)
H3 = st('h3', 13, CYAN, True, 17, 5)
B = st('b', 11.5, HexColor('#e6f0f7'), lead=17, after=8)
SMALL = st('small', 9.5, MUTED, lead=13.5, after=6)
CODE = ParagraphStyle('code', fontName='Courier', fontSize=10.5, leading=15,
                      textColor=HexColor('#a5f3fc'), spaceAfter=8)
P = Paragraph

def bg(canvas, doc):
    canvas.saveState()
    canvas.setFillColor(BG); canvas.rect(0, 0, W, H, stroke=0, fill=1)
    # alone teal in alto a destra, come template guide 60s Tech
    for i in range(28, 0, -1):
        canvas.setFillColor(TEAL)
        try: canvas.setFillAlpha(0.035)
        except Exception: pass
        canvas.circle(W-10*mm, H-8*mm, i*7*mm, stroke=0, fill=1)
    try: canvas.setFillAlpha(1)
    except Exception: pass
    # griglia tech leggera
    canvas.setStrokeColor(HexColor('#0a1e2e')); canvas.setLineWidth(0.4)
    for x in range(0, int(W), 42): canvas.line(x, 0, x, H)
    for y in range(0, int(H), 42): canvas.line(0, y, W, y)
    canvas.restoreState()

def footer(canvas, doc):
    bg(canvas, doc)
    canvas.saveState()
    canvas.setStrokeColor(LINE); canvas.setLineWidth(0.7)
    canvas.line(15*mm, 16*mm, W-15*mm, 16*mm)
    canvas.setFillColor(CYAN); canvas.roundRect(15*mm, 8.5*mm, 9*mm, 5.5*mm, 1.5*mm, stroke=0, fill=1)
    canvas.setFillColor(BG); canvas.setFont('Helvetica-Bold', 7.5)
    canvas.drawCentredString(19.5*mm, 10.3*mm, '60s')
    canvas.setFillColor(MUTED); canvas.setFont('Helvetica', 8.5)
    canvas.drawString(26*mm, 10.3*mm, '60s Tech · 60stech.it · info@60stech.it')
    canvas.drawRightString(W-15*mm, 10.3*mm, f'{doc.page} / {TOTAL}')
    canvas.restoreState()

def cover(canvas, doc):
    bg(canvas, doc)
    canvas.saveState()
    canvas.setFillColor(CYAN); canvas.roundRect(15*mm, H-30*mm, 15*mm, 15*mm, 4*mm, stroke=0, fill=1)
    canvas.setFillColor(BG); canvas.setFont('Helvetica-Bold', 13)
    canvas.drawCentredString(22.5*mm, H-24.5*mm, '60s')
    canvas.setFillColor(white); canvas.setFont('Helvetica-Bold', 15)
    canvas.drawString(34*mm, H-21*mm, '60s Tech')
    canvas.setFillColor(MUTED); canvas.setFont('Helvetica', 9.5)
    canvas.drawString(34*mm, H-26*mm, 'Notizie tech ogni giorno, in 60 secondi')
    canvas.setStrokeColor(LINE); canvas.line(15*mm, 38*mm, W-15*mm, 38*mm)
    canvas.setFillColor(CYAN); canvas.setFont('Helvetica-Bold', 9)
    canvas.drawString(15*mm, 32*mm, 'SEGUICI OGNI GIORNO')
    canvas.setFillColor(white); canvas.setFont('Helvetica', 10)
    canvas.drawString(15*mm, 25*mm, 'Facebook · 60s Tech      Instagram · 60s.tech.it      TikTok · @60s_tech')
    canvas.setFillColor(MUTED); canvas.setFont('Helvetica', 9.5)
    canvas.drawString(15*mm, 18*mm, 'Guide e archivio video su 60stech.it · info@60stech.it')
    canvas.setFillColor(FUCHSIA); canvas.roundRect(15*mm, 44*mm, 22*mm, 1.6*mm, 0.8*mm, stroke=0, fill=1)
    canvas.restoreState()

def callout(title, text, color=AMBER):
    inner = [[P(f'<font color="{color.hexval()}"><b>{title}</b></font>', st('ct', 10.5, color, True, after=4))],
             [P(text, st('cb', 11, HexColor('#e6f0f7'), lead=16, after=0))]]
    t = Table(inner, colWidths=[170*mm])
    t.setStyle(TableStyle([
        ('BACKGROUND', (0,0), (-1,-1), CARD), ('BOX', (0,0), (-1,-1), 1, color),
        ('ROUNDEDCORNERS', [4,4,4,4]), ('LEFTPADDING', (0,0), (-1,-1), 12),
        ('RIGHTPADDING', (0,0), (-1,-1), 12), ('TOPPADDING', (0,0), (-1,-1), 7),
        ('BOTTOMPADDING', (0,0), (-1,-1), 7)]))
    return [Spacer(1, 3*mm), t, Spacer(1, 4*mm)]

def table(rows, widths, header=True):
    data = [[P(f'<b>{c}</b>' if header and r == 0 else c,
               st(f't{r}{i}', 10.5, CYAN if header and r == 0 else HexColor('#e6f0f7'),
                  header and r == 0, 14, 0)) for i, c in enumerate(row)]
            for r, row in enumerate(rows)]
    t = Table(data, colWidths=widths, repeatRows=1 if header else 0)
    style = [('BACKGROUND', (0,0), (-1,-1), CARD), ('GRID', (0,0), (-1,-1), 0.5, LINE),
             ('LEFTPADDING', (0,0), (-1,-1), 8), ('RIGHTPADDING', (0,0), (-1,-1), 8),
             ('TOPPADDING', (0,0), (-1,-1), 6), ('BOTTOMPADDING', (0,0), (-1,-1), 6),
             ('VALIGN', (0,0), (-1,-1), 'MIDDLE')]
    if header: style.append(('BACKGROUND', (0,0), (-1,0), HexColor('#0e2a3a')))
    t.setStyle(TableStyle(style))
    return [Spacer(1, 2*mm), t, Spacer(1, 4*mm)]

CROPS = {}  # via il vuoto sotto lo screenshot
def img(name, width_mm, caption):
    path = os.path.join(base, 'images', name)
    im = PILImage.open(path)
    if name in CROPS:
        im = im.crop((0, 0, im.width, int(im.height*CROPS[name])))
        path = f'/tmp/ccm-{name}'; im.save(path)
    iw, ih = im.size
    pic = Image(path, width=width_mm*mm, height=width_mm*ih/iw*mm)
    pic.hAlign = 'CENTER'
    cap = P(caption, ParagraphStyle('cap', parent=SMALL, alignment=1))
    return [pic, cap]

def section(num, title, sub):
    return [P(f'CAPITOLO {num:02d}', KICK), P(title, H2),
            P(sub, st('sub', 12, MUTED, lead=17, after=10)),
            HRFlowable(width='100%', thickness=0.7, color=LINE, spaceAfter=6)]

story = []
# COPERTINA
story += [Spacer(1, 62*mm), P('GUIDA GRATUITA 60S TECH', KICK),
          P('Copilot Credits<br/>Monitor', H1),
          P('<font color="#22d3ee"><b>crediti Copilot sotto controllo</b></font>',
            st('h1b', 24, CYAN, True, 30, 12)),
          P('Percentuale del mese, budget giornaliero sui giorni lavorativi, proiezione di fine mese, '
            'autocompletamento, breakdown modelli e task, storico e Insights: tutto dentro VS Code, '
            'senza aprire il sito GitHub.', st('lead', 13, MUTED, lead=19, after=14)),
          P('Dicembre 2026 · Versione 0.3.0 · Router cloud a tre livelli · Per chi usa GitHub Copilot · Lettura 12 minuti', SMALL),
          Spacer(1, 8*mm), P('IN QUESTA GUIDA', KICK),
          P('installazione VSIX 0.3.0 · login senza rifare la password · pacing lun–ven<br/>'
            'router Lightweight/Versatile/Powerful · catalogo modelli · costo per task riuscito', B),
          PageBreak()]
# INDICE
story += [P('IN QUESTA GUIDA', KICK), P('Indice', H2), Spacer(1, 4*mm)]
toc = [('Installazione passo passo', 'VSIX in cinque minuti, login derivato da VS Code'),
       ('Prima configurazione', 'Piano, giorni lavorativi, festività, frequenza refresh'),
       ('Dashboard e pacing', 'Budget giorno e proiezione, con esempio numerico'),
       ('Autocompletamento', 'Completions e next edit: quando sono illimitate'),
       ('Breakdown modelli e task', 'Cosa dà GitHub, cosa ricava il plugin, import CSV'),
       ('Insights: consumare meglio', 'Statistiche con numero per spendere meno crediti'),
       ('Storico e SQLite', 'Mese corrente giornaliero, mesi passati aggregati'),
       ('Limiti piani e aggiornamento', 'Prezzi, crediti e plans.json che si aggiorna da solo'),
       ('Privacy e limiti onesti', 'API interna, token, cosa il plugin non fa'),
       ('Problemi comuni', 'FAQ e checklist finale'),
       ('Router multi-modello 0.3.0', 'Tre livelli cloud per piano, catalogo, A/B, verifica Free'),
       ('Ollama cloud separato', 'Provider opzionale, budget proprio, nessun locale nel router')]
for i, (t, s) in enumerate(toc, 1):
    story.append(Table([[P(f'{i:02d}', st('n', 13, CYAN, True, after=0)),
                         P(f'<b>{t}</b><br/><font color="#a8bfd0">{s}</font>',
                           st('ti', 12, white, lead=16, after=0))]],
                       colWidths=[14*mm, 156*mm],
                       style=TableStyle([('LEFTPADDING', (0,0), (-1,-1), 0),
                                         ('BOTTOMPADDING', (0,0), (-1,-1), 9),
                                         ('VALIGN', (0,0), (-1,-1), 'TOP')])))
story += callout('COME USARE QUESTA GUIDA',
                 'Se hai fretta: capitolo 1 per installare, capitolo 2 per configurare, capitolo 3 per leggere '
                 'la dashboard. Le immagini mostrano dati di esempio dichiarati, non un account reale.', CYAN)
story += [PageBreak()]
# 1 INSTALLAZIONE
story += section(1, 'Installazione passo passo', 'Cinque minuti, nessuna password da reinserire.')
story += [P('Requisiti', H3),
          P('VS Code 1.90 o superiore e un account GitHub con Copilot attivo (Free, Pro, Pro+, Max, '
            'Student, Business o Enterprise). Vie di installazione: VSIX da Releases, terminale con code --install-extension, oppure build sviluppatore da sorgente. Se in VS Code sei già loggato con GitHub, il plugin deriva quella '
            'sessione: al primo avvio VS Code chiede solo un consenso una tantum, un click, perché '
            'un\u2019estensione vuole usare il tuo account. Nessun nuovo login con password.', B),
          P('Passo 1 — Scarica il file .vsix', H3),
          P('Dalla pagina Releases del repository GitHub scarica <b>copilot-credits-monitor-0.3.0.vsix</b>. '
            'Se la Release non esiste ancora, build da sorgente: clona il repo, <b>npm install</b>, '
            '<b>npm run compile</b>, poi F5 in VS Code per l\u2019Extension Development Host.', B),
          P('Passo 2 — Installa in VS Code', H3),
          P('Pannello Extensions (Ctrl+Shift+X), menu <b>…</b> in alto, <b>Install from VSIX…</b>, '
            'scegli il file scaricato. In alternativa da terminale:', B),
          P('code --install-extension copilot-credits-monitor-0.3.0.vsix', CODE),
          P('Passo 3 — Ricarica e collega', H3),
          P('Ricarica la finestra quando VS Code lo propone. In basso compare la status bar minimale, '
            'tipo «🔴 Copilot Pro 62% · oggi 82% · trend 116% · 📈 27/01» (Free: due icone separate AI modelli/chat e tastiera completions, colori 85/95 indipendenti, n/d se snapshot assente). Il cerchio usa la metrica peggiore tra percentuale attuale e trend fine mese: verde fino a 85%, arancione sopra 85%, rosso sopra 95% (85 esatto verde, 95 esatto arancione). Nell\u2019esempio è rosso per trend 116%. Click icona modelli: finestra dedicata Modelli e task. Nel Free, click icona tastiera: Autocompletamento dedicato. Menu/settings da navigazione finestre o Palette comandi. Se non sei loggato, dal menu parte il login GitHub '
            'normale di VS Code.', B)]
story += img('statusbar.png', 155, 'Status bar ingrandita: periodo parziale, trend 116% e data breve esaurimento 27/01; Free completions 📈 22/01 (esempio).')
story += callout('IL REFRESH NON COSTA CREDITI',
                 'Leggere la quota è una chiamata API GitHub normale: gratuita, non consuma AI Credits '
                 'né completions. I crediti si spendono solo usando Copilot Chat, agenti e CLI.', GREEN)
story += [PageBreak()]
# 2 CONFIGURAZIONE
story += section(2, 'Prima configurazione', 'Piano giusto e giorni lavorativi veri: il pacing dipende da qui.')
story += [P('Apri le impostazioni dal menu rapido della status bar, oppure Settings VS Code filtrate '
            'su «Copilot Credits Monitor». Le voci che contano:', B)]
story += table([['Impostazione', 'Default', 'A cosa serve'],
                ['Piano', 'da scegliere', 'Free, Pro, Pro+, Max, Business, Enterprise, legacy'],
                ['Giorni lavorativi', 'lun–ven', 'Denominatore del budget giornaliero'],
                ['Festività', 'vuoto', 'Date YYYY-MM-DD escluse dal budget'],
                ['Inizio periodo', 'vuoto', 'periodStartDate acquisto a mese iniziato: periodo parziale fino al reset'],
                ['Orario lavoro', '09:00-18:00', 'Pausa 13:00-14:00, giornata 8h, default dichiarati modificabili'],
                ['Calendario', 'mese corrente', 'Festività/ferie/permesso ore e orario singolo giorno, anytime, undo/reset'],
                ['Frequenza refresh', '15 minuti', 'Ogni quanto rilegge la quota, minimo 1'],
                ['Soglie cerchio', '85% / 95%', 'Arancione sopra 85, rosso sopra 95, peggiore attuale/trend'],
                ['Data esaurimento status bar', 'attiva', 'Data breve solo se trend oltre 100% e data prima del reset, disattivabile'],
                ['Guardrail soft-lock', '100% step 10', 'Avviso e sblocco esplicito, non blocca Copilot'],
                ['Router 60s Tech', 'Bilanciato', 'Tre livelli cloud Lightweight/Versatile/Powerful per piano, nessun locale'],
                ['Override crediti', 'vuoto', 'Limite manuale: vince su tutto'],
                ['Config remota limiti', 'attiva', 'Aggiorna plans.json ogni 24 ore']],
               [48*mm, 32*mm, 90*mm])
story += [P('La frequenza di aggiornamento si indica in minuti: 15 è un buon equilibrio. A 1 minuto '
            'resta gratuito e largamente sotto il rate limit API GitHub, ma non serve: la quota '
            'cambia solo quando usi Copilot.', B)]
story += img('settings.png', 150, 'Calendario settings gennaio 2027: festività, ferie e permesso marcati, ridistribuzione immediata (esempio).')
story += [P('<b>Calendario configurabile in qualsiasi momento</b>: impostazioni guidate → calendario mese corrente, seleziona Festività/Ferie/Permesso/Non lavorativo e clicca i giorni, anche passati o futuri, oppure Tab + Invio/Spazio. Salvataggio settings e SQLite con storico marcature, undo ultima modifica e reset mese; budget giorno, media trend, data esaurimento e guardrail si ridistribuiscono subito. Mese successivo precompilabile solo su conferma con weekend e festività italiane note.', B)]
story += [PageBreak()]
# 3 DASHBOARD
story += section(3, 'Dashboard e pacing', 'Due percentuali da guardare: mese e oggi.')
story += [P('<b>Percentuale del mese</b>: crediti usati sul totale del piano. '
            '<b>Percentuale di oggi</b>: consumo del giorno sul budget giornaliero, cioè crediti del '
            'piano divisi per i giorni lavorativi del periodo effettivo. Acquisto il 10 gennaio con reset 1 febbraio: periodo parziale 10 gen–1 feb, 15 giorni lavorativi, budget 100/giorno invece di 71,4 del mese pieno; imposta periodStartDate, altrimenti mese pieno dichiarato. Weekend, festività, ferie e permessi marcati nel calendario settings non '
            'consumano budget: se lavori il sabato, quel consumo si spalma sui giorni lavorativi.', B),
          P('Esempio numerico completo', H3)]
story += table([['Voce', 'Valore'],
                ['Piano Pro', '1.500 crediti/mese'],
                ['Periodo parziale', '10 gen–1 feb, 15 giorni lavorativi (mese pieno 21)'],
                ['Budget giorno', '1.500 ÷ 15 = 100 crediti'],
                ['Usati dopo 8 giorni lavorativi', '930 crediti = 62% del piano'],
                ['Media giorno lavorativo', '930 ÷ 8 = 116,3 crediti (media calendario 84,5 distinta)'],
                ['Proiezione fine periodo', '116,3 × 15 ≈ 1.744 = 116%'],
                ['Budget ricalcolato', '(1.500 − 930) ÷ 8 = 71,3 crediti/giorno']],
               [70*mm, 100*mm])
story += [P('<b>Cerchio colore</b>: verde fino a 85%, arancione sopra 85%, rosso sopra 95%, calcolato sulla metrica peggiore tra percentuale attuale e trend fine mese. Tooltip e banner dicono quale metrica ha determinato il colore, con valori e soglie configurabili validate (rossa maggiore arancione).', B),
          P('<b>Data probabile di esaurimento</b>: solo quando il trend fine mese supera il 100% e la data calcolata cade prima del reset/scadenza piano, dashboard, finestra Modelli e task e tooltip indicano data e ora locale stimate al ritmo medio dei giorni lavorativi configurati, festività escluse (esempio: mer 27/01/2027 ore 14:40). In status bar data breve «📈 25/12», disattivabile con showExhaustionInStatusBar. Trend fino a 100% oppure data uguale/successiva al reset: proiezione normale visibile, nessun trend/data di esaurimento. Crediti già esauriti: dichiarato, nessuna data futura inventata. La dashboard mostra anche grafico degli '
            'snapshot, calendario del mese corrente e confronto con i mesi passati. Se la proiezione '
            'supera il 100%, il budget ricalcolato ti dice quanto puoi spendere al giorno da oggi '
            'per arrivare a fine mese senza overage.', B)]

story += [P('Guida principiante: ore lavorative, permesso e trend orario', H3),
          P('Il calcolo primario è in <b>ore lavorative</b>, giorni pesati vista secondaria. Default dichiarati modificabili: lavoro <b>09:00-18:00</b>, pausa <b>13:00-14:00</b>, giornata <b>8 ore</b>. Fine dopo inizio, pausa opzionale vuota = nessuna pausa, ore giornata derivata o override dichiarato.', B)]
story += table([['Esempio numerico', 'Calcolo'], 
                ['Periodo parziale acquisto 10 gen, reset 1 feb', '15 giorni x 8h = 120 ore; Pro 1.500 / 120 = 12,50 crediti/ora'],
                ['Permesso 4 ore su giornata 8', 'Mezza giornata lavorabile; periodo 116 ore; budget 12,93 crediti/ora'],
                ['Override singolo giorno', '09:00-15:00 pausa 13:00-14:00 = 5h, meno permesso 2h = 3 ore lavorabili'],
                ['Media reale e trend', '930 usati / 63 ore trascorse = 14,76/ora; trend 14,76 x 120 = 1.771 crediti'],
                ['Trend orario alle 12:00', 'Trascorse 3 ore su 8 secondo orario/pausa, non giornata intera'],
                ['Data esaurimento', 'Solo trend oltre 100% e data prima del reset piano']],
               [62*mm, 108*mm])
story += [P('Calendario modificabile in qualsiasi momento, anche giorni passati/futuri e orario di ogni singolo giorno, con undo, reset giorno/mese e storico. Tabella consumi giorno: tipo, ore lavorabili, crediti, percentuale budget giorno e fonte snapshot/CSV. A ogni refresh snapshot orario, grafico crediti/ora e media mobile ultime ore lavorative dichiarate; fuori orario trend fermo salvo consumo reale registrato.', B)]
story += img('dashboard.png', 150, 'Dashboard periodo parziale: media trend, budget giorno e crediti consumati ogni giorno (esempio).')
story += [P('<b>Finestra dedicata Modelli e task</b>: clicca l\u2019icona modelli in status bar (icona AI nel Free) per uso dettagliato Planning, Ricerche, Programmazione, Debug, Progettazione e Altro/Non classificato, rettangoli segmentati per modello in scala crediti piano, statistiche giornaliere mese corrente, storico mesi passati aggregati con confronto e Insights. Comando Palette separato: «Copilot Credits: apri Modelli e task».', B)]
story += img('models-task.png', 150, 'Modelli e task dedicato: rettangoli in scala piano, giornaliero, storico, Insights (esempio).')
story += [PageBreak()]
# 4 AUTOCOMPLETAMENTO
story += section(4, 'Autocompletamento', 'Completions e next edit suggestions hanno un contatore separato.')
story += [P('Il plugin legge gli snapshot quota <b>completions</b> e <b>chat</b> quando GitHub li '
            'restituisce e mostra usati, rimanenti, percentuale del mese, budget giorno lavorativo e '
            'proiezione, come per i crediti.', B),
          P('Sui piani pagati le completions sono <b>illimitate</b> e fuori dal meter AI Credits: '
            'la dashboard scrive «illimitato», senza inventare una percentuale. Sul piano Free il '
            'limite noto è <b>2.000 completions al mese</b>. Se lo snapshot manca o è illimitato, '
            'il plugin lo dichiara invece di stimare.', B)]
story += [P('Nel piano Free le due icone sono separate e cliccabili: AI modelli apre <b>Modelli e task</b>, tastiera completions apre la sezione dedicata <b>Autocompletamento</b>. Comando Palette separato: «Copilot Credits: apri Autocompletamento». Colori 85/95 indipendenti. Solo se il trend completions supera il 100% e la data calcolata cade prima del reset/scadenza piano, icona tastiera mostra data breve «📈 22/01» e tooltip, dashboard e finestra Autocompletamento indicano data e ora locale probabili di esaurimento completions, stima sui giorni lavorativi; trend fino a 100% oppure data uguale/successiva al reset: nessuna data di esaurimento.', B)]
story += img('completions-free.png', 150, 'Autocompletamento Free: trend completions 150%, esaurimento probabile ven 22/01 ore 17:00 stima (esempio).')
story += callout('ATTENZIONE — DUE CONTATORI DIVERSI',
                 'Chat e agenti spendono AI Credits a token. Autocompletamento e next edit, sui piani '
                 'pagati, non li spendono. Confonderli porta a credere di aver finito i crediti '
                 'quando è solo il contatore Free delle completions, o viceversa.', AMBER)
# 5 BREAKDOWN
story += section(5, 'Breakdown modelli e task', 'GitHub dà il totale: la distribuzione va ricavata, e va detto.')
story += [P('L\u2019endpoint quota restituisce solo il totale usato e rimanente, non la ripartizione '
            'per modello o tipo di task. Il plugin la costruisce da tre fonti, sempre etichettate:', B),
          P('<b>1. Snapshot locali</b> — serie giornaliera reale del totale, dal giorno di installazione.<br/>'
            '<b>2. Import CSV</b> — report usage GitHub (Get usage report dalla pagina billing): '
            'parsing tollerante ai nomi colonna, dedup su hash file, breakdown modello/task dai dati veri.<br/>'
            '<b>3. Stime</b> — da log locali Copilot quando leggibili, solo conteggi token e modello, '
            'mai contenuto prompt. Marcate «stima», mai presentate come dati ufficiali GitHub.', B),
          P('<b>Categorie task</b>: Planning, Ricerche, Programmazione, Debug, Progettazione, '
            'Altro/Non classificato, configurabili. Classificazione trasparente: tag manuale utente '
            'prima, categoria/tag CSV poi, euristica dichiarata su titolo sessione/comandi/parole chiave '
            'configurabili, mai contenuto codice salvato. Dashboard mostra % non classificato e fonti; '
            'correggi con «Copilot Credits: correggi categoria task».', B),
          P('<b>Rettangoli</b>: uno per categoria task, lunghezza in scala sui crediti del piano (barra piena = 100% piano), segmenti '
            'interni per modello (somma 100% categoria), legenda, crediti/% totale/% piano/richieste, '
            'tooltip e testo accessibile. Vista alternativa a toggle: rettangoli per modello segmentati '
            'per categoria. Senza breakdown: stato vuoto onesto con import CSV, nessun dato inventato.', B)]
story += [PageBreak()]
# 6 INSIGHTS
story += section(6, 'Insights: consumare meglio', 'Statistiche con un numero davanti, non consigli generici.')
story += [P('La sezione Insights risponde a una domanda: dove posso risparmiare crediti senza '
            'lavorare peggio? Ogni consiglio porta il suo numero e l\u2019etichetta dato o stima:', B),
          P('• Modello e task più costosi, costo medio per richiesta.<br/>'
            '• Simulazione: stesso volume Powerful spostato su Lightweight/Versatile, risparmio stimato.<br/>'
            '• Costo per task riuscito per categoria/modello/piano; sotto 10 task per cella: campione insufficiente.<br/>'
            '• Quota di task brevi fatti al livello Powerful, i più facili da spostare.<br/>'
            '• Giorni sopra budget, consumo weekend contro giorni lavorativi.<br/>'
            '• Crediti che sprecherai a fine mese, oppure overage previsto, al ritmo attuale.<br/>'
            '• Efficienza contesto e cache solo se esistono dati token reali da CSV o log.<br/>'
            '• Risparmio contesto stimato dichiarato per preset e contesto medio reale se il CSV ha token input/output/cache.', B),
          P('Esempio di lettura: «il 55% dei crediti va al modello più costoso; spostando i task '
            'brevi su Lightweight risparmi circa 341 crediti al mese». Se i dati non '
            'bastano, Insights dice cosa manca e come ottenerlo, invece di inventare.', B)]
story += [P('Guardrail crediti: soft-lock onesto', H3),
          P('Un\u2019estensione VS Code <b>non può intercettare/vietare richieste Copilot né cambiare '
            'modello automaticamente</b>. Il guardrail avvisa a 100/110/120...% del budget giorno '
            '(configurabile, modale opzionale), segna status bar/dashboard 🔒 soft-lock e richiede '
            'sblocco esplicito con conferma fino alla soglia successiva. Log sblocchi in SQLite, reset '
            'giorno dopo, disattivabile, mai chiusura VS Code/Copilot. Auto-calibratura: costo medio '
            'per categoria/modello dallo storico, budget residuo giorni lavorativi, tetti task/sessione '
            'suggeriti, proiezione con/senza primo tentativo Lightweight su task semplici, etichetta stima.', B),
          P('Router 60s Tech multi-modello 0.3.0', H3),
          P('Comando «Copilot Credits: piano router modelli»: <b>tre livelli cloud</b> Lightweight, '
            'Versatile e Powerful calibrati sul piano, <b>nessun modello locale nel router</b>. '
            'Free/Student: solo Auto model selection, nessun nome modello forzato. Da Pro: matrice '
            'nominativa con fallback ed escalation per Planning, Ricerche, Programmazione, Debug e '
            'Progettazione; preset Risparmio/Bilanciato/Qualità, tetti crediti, soglie 85/95/110/100. '
            'Genera tre agenti separati per livello più entry <b>Router 60s Tech</b> da Lightweight, '
            'con handoff al livello superiore <b>confermato da te</b>: niente routing automatico per '
            'richiesta. Anteprima diff, conferma, backup, rollback, marcatori sezione gestita. '
            'Dettaglio completo nel capitolo 14.', B),
          P('<b>Ripristino predefinito:</b> comando/pulsante dashboard/impostazioni guidate «Ripristina '
            'Router 60s Tech predefinito» riporta le sole sezioni gestite al template originale di '
            'installazione versionato incluso nel VSIX: anteprima diff, conferma, backup versione '
            'corrente, modifiche utente fuori dai marcatori preservate, annullabile con rollback '
            'piano router, log in SQLite.', B)]
story += [P('Ottimizzazione contesto chat', H3),
          P('Preset <b>Risparmio / Bilanciato / Qualità</b> in settings guidati e comando piano router. '
            'Regole Router: riassunto sessione, solo file rilevanti, mai intero repo di default, limiti '
            'file/righe/token stimati per task. Esempio Bilanciato Debug: max 8 file, 350 righe/file, '
            'circa 20.000 token, riassunto max 20 righe. Contesto stabile prima del variabile per riuso '
            'cache, nuova chat a cambio task, compaction con decisioni, file aperti, errori e prossimi passi.', B),
          P('Esclusioni file grandi, binari e generati proposte in <b>.copilotignore</b> solo con anteprima '
            'diff, conferma, backup e rollback. Avviso onesto: .copilotignore non è un controllo '
            'ufficialmente documentato da GitHub; le content exclusion ufficiali sono impostazioni '
            'enterprise/organization/repository Business/Enterprise e non sono supportate in Edit/Agent '
            'mode VS Code. Non usarlo come garanzia di esclusione o sicurezza.', B),
          P('Esempio risparmio stimato dichiarato: Bilanciato -22% token contesto; su 1.000 crediti circa '
            '220 risparmiati, totale stimato 780. Stima, non misura. Se il CSV contiene token input/output/cache, '
            'Insights mostra contesto medio reale input+cache, cache media e massimo; senza token dice cosa manca. '
            'Icona trend: 📈 compare solo quando compare la data di esaurimento, trend sopra 100% e data prima '
            'del reset, anche completions Free: «📈 gg/mm».', B)]
story += img('router-60s-tech.png', 150, 'Selezione profilo Router 60s Tech in Copilot Chat (mockup leggibile).')
# 7 STORICO
story += section(7, 'Storico e SQLite', 'Mese corrente giorno per giorno, mesi passati aggregati.')
story += [P('Lo storico vive in un file <b>SQLite</b> nell\u2019area dati del plugin '
            '(globalStorage di VS Code, file copilot-credits-monitor.sqlite), mai nel workspace del '
            'progetto. Dentro: snapshot quota, sintesi giornaliere, breakdown, import e cache limiti. '
            'Nessun token, nessun prompt, nessun contenuto di codice; account solo come hash.', B),
          P('<b>Mese corrente</b>: dettaglio giornaliero con calendario crediti e completions.<br/>'
            '<b>Mesi passati</b>: aggregati mensili per quota, modello e task, con giorni sopra budget '
            'e confronto mese su mese. Al cambio mese la compattazione è automatica e idempotente.<br/>'
            '<b>Retention</b>: 13 mesi default, snapshot grezzi 7 giorni, dettaglio giornaliero dei '
            'mesi passati configurabile (default nessuno). Export CSV/JSON, apri cartella dati e '
            'cancella storico con conferma sono nel menu rapido.', B),
          P('Lo storico parte dall\u2019installazione: GitHub non restituisce la serie giornaliera '
            'passata. I mesi precedenti si riempiono importando il report usage CSV, che entra già '
            'aggregato mensile.', B)]
story += [PageBreak()]
# 8 LIMITI PIANI
story += section(8, 'Limiti piani e aggiornamento', 'I numeri cambiano: il plugin li segue senza reinstallare.')
story += [P('Dal 1° giugno 2026 Copilot si misura in <b>AI Credits</b>: 1 credito vale 0,01 $, '
            'chat e agenti spendono a token secondo il modello, reset il 1° del mese UTC, crediti '
            'non usati persi. Prezzi e limiti correnti:', B)]
story += table([['Piano', 'Prezzo', 'Crediti/mese', 'Note'],
                ['Free / Student', '0 $', 'allowance non quantificata', 'Auto only, nessun modello forzato; Free 2.000 completions/mese'],
                ['Pro', '10 $/mese', '1.500', '1.000 base + 500 flex'],
                ['Pro+', '39 $/mese', '7.000', '3.900 base + 3.100 flex, Powerful pieno'],
                ['Max', '100 $/mese', '20.000', '10.000 base + 10.000 flex'],
                ['Business', '19 $/utente', '1.900/utente', 'Pool condiviso organizzazione'],
                ['Enterprise', '39 $/utente', '3.900/utente', 'Pool condiviso enterprise']],
               [32*mm, 30*mm, 38*mm, 70*mm])
story += [P('<b>Router per piano (0.3.0)</b>: Pro escalation fino a Sonnet 5.6/Kimi K3.1 Pro/GPT-5.3-Codex, '
            'niente Opus/Fable/Sol/Astra/Carbon non inclusi; Pro+/Max Powerful pieno (Max: alcuni legacy '
            'assenti, esclusi nel diff); Business/Enterprise salvo policy admin e retention/ZDR, soglie anche '
            'sul pool condiviso; piano sconosciuto = comportamento Free prudente. Overage solo con budget '
            'AI credits e opt-in esplicito, mai assunto su Free.', B),
          P('<b>Niente sconto annuale oggi</b>: le opzioni 100 $/anno Pro e 390 $/anno Pro+ sono '
            'state ritirate nella primavera 2026; 12 mesi costano 120, 468 e 1.200 $. Chi aveva un '
            'annuale resta sulle vecchie premium requests (Pro 300, Pro+ 1.500) fino a scadenza: '
            'il plugin supporta la modalità legacy.', B),
          P('Aggiornamento automatico dei limiti, tre livelli', H3),
          P('<b>1. Entitlement account</b> — il totale reale restituito da GitHub per il tuo piano: '
            'se GitHub cambia i crediti, il denominatore segue da solo.<br/>'
            '<b>2. plans.json remoto</b> — file versionato nel repo, scaricato ogni 24 ore, validato, '
            'con cache e fallback; solo dati JSON, mai codice eseguito. Dalla 0.3.0 include il catalogo modelli models[]: id runtime, categoria, prezzi, piani eleggibili, stato GA/ritirato, sostituto e data verifica; fallback remoto, cache, bundled; disattivabile con remotePlansEnabled false.<br/>'
            '<b>3. Valori bundled</b> — se sei offline o la config è invalida.<br/>'
            'Priorità: override manuale, entitlement, config remota, bundled. La dashboard mostra '
            'fonte e data del limite usato; se un valore cambia, avviso una tantum vecchio → nuovo. '
            'Fetch remoto disattivabile nelle impostazioni.', B)]
story += [PageBreak()]
# 9 PRIVACY
story += section(9, 'Privacy e limiti onesti', 'Cosa fa il plugin, cosa non fa, dove può rompersi.')
story += [P('La quota si legge con la sessione GitHub di VS Code da un endpoint interno GitHub '
            '<b>non documentato</b>: è lo stesso usato da altre estensioni, ma GitHub può cambiarlo '
            'senza preavviso. Se succede, il plugin mostra l\u2019ultimo valore come stale e lo '
            'dichiara, non inventa numeri.', B),
          P('Token mai salvato né loggato dal plugin: resta gestito da VS Code. Nessuna telemetria, '
            'nessuna analytics. Snapshot e storico solo numeri, in locale. La config remota è JSON '
            'validato ma non firmato: limite dichiarato, disattivabile per uso offline o privacy '
            'totale. Breakdown modelli/task non è un dato ufficiale in tempo reale: vedi capitolo 5.', B)]
story += callout('REGOLA PRATICA',
                 'Installa solo da Release del repo ufficiale o build da sorgente che hai letto. '
                 'Un plugin che legge la tua sessione GitHub merita la stessa attenzione di '
                 'qualsiasi strumento che tocca le credenziali.', AMBER)
# 10 FAQ
story += section(10, 'Problemi comuni', 'FAQ rapide e checklist finale.')
story += [P('<b>Trattino in status bar?</b> Sessione GitHub assente o endpoint cambiato: menu rapido, '
            'refresh, eventuale login VS Code.<br/>'
            '<b>Percentuale di oggi assente?</b> Snapshot giornaliero in costruzione dal primo refresh.<br/>'
            '<b>Breakdown vuoto?</b> Importa il report usage CSV dalla pagina billing GitHub.<br/>'
            '<b>Completions «illimitato»?</b> Normale sui piani pagati.<br/>'
            '<b>Devo rifare login?</b> No: sessione derivata da VS Code, consenso una tantum.<br/>'
            '<b>Il refresh consuma crediti?</b> No, lettura quota gratuita.<br/>'
            '<b>Aggiornare il plugin?</b> Installa il nuovo .vsix sopra il vecchio, storico conservato.<br/>'
            '<b>Disinstallare?</b> Extensions, ingranaggio, Uninstall; lo storico SQLite resta nella '
            'globalStorage finché non lo cancelli dal menu o a mano.', B),
          P('Checklist finale', H3),
          P('[ ] Piano impostato giusto &nbsp; [ ] Giorni lavorativi e festività veri &nbsp; '
            '[ ] Refresh 15 minuti &nbsp; [ ] Prima lettura dashboard: mese %, oggi %, proiezione &nbsp; '
            '[ ] Import CSV per breakdown e mesi passati', B),
          Spacer(1, 6*mm),
          P('Guida gratuita 60s Tech · 60stech.it — Seguici per notizie tech ogni giorno, in 60 secondi.',
            st('end', 11, CYAN, True, 16, 0))]

story += [PageBreak()]
story += section(11, 'Ollama e provider separati', 'Chat e autocompletamento possono usare provider diversi.')
story += [P('Provider <b>Copilot / Ollama / Entrambi</b>. API ufficiali Ollama: <b>/api/balance</b> crediti inclusi/acquistati e periodo reset, <b>/api/usage?range=30d&amp;group_by=model</b> richieste/token/costo modello. API key solo <b>VS Code SecretStorage</b>, mai settings/log/SQLite. Pro 20 $/mese o 200 $/anno con 60 $ crediti uso/mese; Max 100 $ con 300 $; Pay as you go 0 $ a token. Chat locale illimitata solo come monitoraggio status/breakdown: <b>nessun modello locale entra nel router 0.3.0</b>, Ollama router è solo cloud separato (Lightweight glm-5.3-flash:cloud, Powerful glm-5.3:cloud/glm-5.4:cloud, budget proprio mai sommato a Copilot). Reset giorno inizio abbonamento secondo balance, anche annuale. Piani in plans.json aggiornabile.', B),
 P('Due indicatori sempre provider+piano: <b>CHAT</b> e <b>COMPLETIONS</b>, colori/trend indipendenti. Esempio chat Ollama Pro 42% + completions Copilot Free 88%, 240 rimasti; oppure chat Copilot Pro + completions Ollama locale ∞ (monitoraggio, non router). Click indicatore chat: dropdown QuickPick chat Copilot/Ollama Pro/locale/Automatico, spunta corrente, associazione per chat e switch tra chat. Click completions: dropdown separato completions globale/workspace. VS Code status bar non ha dropdown nativo: QuickPick ancorato comando.', B),
 P('Limite API dichiarato: VS Code non espone id sessione chat generica, chat attiva generica o cambio modello picker. Rilevamento reale solo participant Router 60s Tech; altrimenti associazione manuale tab, ultimo usato o inferenza dichiarata, mai finta. Pacing ore/calendario, data trend solo prima reset, guardrail e storico SQLite provider separato.', B)]
story += img('statusbar.png', 155, 'Chat e completions separati, esempi Ollama Pro/Copilot Free e Copilot Pro/Ollama locale (dati esempio).')
story += img('ollama.png', 150, 'Dettaglio Ollama Pro, periodo abbonamento e modelli (dati esempio).')

story += [PageBreak()]
story += section(12, 'Timezone e lingua / Timezone and language', 'Ore lavorative rimanenti fino al reset, nel tuo timezone.')
story += [P('<b>Timezone IANA configurabile</b>: impostazioni guidate oppure <b>copilotCredits.timeZone</b> (es. Europe/Rome; vuoto = sistema, invalido = sistema dichiarato). Orario lavoro, pausa, calendario giorno locale, trend orario e data esaurimento sono in quel timezone, <b>DST/ora legale automatica</b>.', B),
 P('<b>Reset Copilot</b> 00:00 UTC il 1° del mese = <b>01:00 Europe/Rome inverno, 02:00 ora legale</b>. Reset Ollama da periodo balance convertito uguale. Dashboard e tooltip status bar mostrano timezone, reset convertito, <b>ore lavorative rimanenti fino al reset</b> (segmenti orario/pausa/permessi/festività, cap al reset anche a metà giornata) e ore di calendario. Esempio 28/12 14:17 Roma, 9-18 pausa 13-14, reset 1/1 01:00: 3,7 + 8 + 8 + 8 = <b>27,7 ore lavorative</b>.', B),
 P('<b>Lingua Italiano/English</b>: <b>copilotCredits.language</b> auto (default, lingua VS Code: inglese English, altrimenti Italiano), it oppure en. Status bar, dashboard, settings guidate, calendario e notifiche principali tradotti; date/numeri locale it-IT/en-GB coerenti col timezone.', B),
 P('<b>English</b>: configurable IANA timezone (empty = system), DST-aware work hours remaining until reset, Copilot reset 00:00 UTC converted, Ollama period converted, Italiano/English interface with locale-aware dates/numbers.', B)]
story += img('calendar.png', 150, 'Calendario con timezone Europe/Rome e lingua Italiano/English (esempio).')
story += img('settings.png', 150, 'Settings: copilotCredits.timeZone e copilotCredits.language (esempio).')
story += [PageBreak()]
story += section(13, 'Calendario crediti consumati', 'Dropdown Pianificazione, Crediti consumati o Entrambi.')
story += [P('Nel calendario scegli dal <b>dropdown</b>: <b>Pianificazione</b> (festività, ferie, Permesso), <b>Crediti consumati</b> oppure <b>Entrambi</b>. Ogni data mostra crediti del giorno e percentuale del budget giornaliero: <b>verde fino a 85%, arancio sopra 85%, rosso sopra 95%</b>. Dato mancante = <b>dato assente</b>, mai zero inventato. Completions Free separate con propria percentuale.', B),
 P('Passando sopra una data, tooltip con provider, task/modello e fonte: snapshot delta, CSV importato o SQLite; stimato se il delta copre giorni senza snapshot. Giorno locale nel timezone IANA configurato, interfaccia Italiano/English. In vista Crediti il click non modifica la pianificazione.', B)]
story += img('calendar-credits.png', 155, 'Calendario Entrambi: pianificazione e crediti per data, colori budget 85/95, assenti dichiarati (esempio).')


story += [PageBreak()]
story += section(14, 'Router multi-modello 0.3.0', 'Tre livelli cloud calibrati per piano, catalogo versionato, costo per task riuscito.')
story += [P('<b>I tre livelli.</b> <b>Lightweight</b>: primo tentativo su task delimitati e verificabili. '
            '<b>Versatile</b>: lavoro normale, multi-file moderato, debug riproducibile. <b>Powerful</b>: '
            'architettura, bug difficili, migrazioni, rischio alto o fallimento verificato dei livelli '
            'precedenti. <b>Nessun modello locale è un livello o un fallback del router</b>: solo Copilot '
            'cloud e, se lo selezioni tu, Ollama cloud come provider separato con budget proprio.', B),
          P('<b>Tre agenti + handoff.</b> Il plugin genera Router 60s Tech Lightweight, Versatile e Powerful '
            'più l\u2019entry Router 60s Tech che parte da Lightweight, ognuno con model preferito e fallback '
            'e handoff al livello superiore <b>confermato da te</b>. Limite onesto: niente routing automatico '
            'per richiesta, un\u2019estensione non intercetta Copilot né cambia modello a metà chat; VS Code '
            'sceglie il primo modello disponibile dell\u2019agente che hai scelto.', B)]
story += table([['Piano', 'Crediti', 'Router 0.3.0'],
                ['Free / Student', 'allowance n.q.', 'Auto only: nessun nome modello forzato, contesto/pacing/tetti'],
                ['Pro', '1.500/mese', 'Matrice Lightweight/Versatile, escalation fino a Sonnet 5.6/Kimi/Codex'],
                ['Pro+ / Max', '7.000 / 20.000', 'Powerful pieno; Max alcuni legacy assenti, esclusi nel diff'],
                ['Business / Enterprise', '1.900 / 3.900 pool', 'Come Pro+ salvo policy admin/retention, soglie anche sul pool'],
                ['Legacy annuale', 'premium requests', 'Moltiplicatori legacy, matrice prezzi token non applicabile']],
               [42*mm, 34*mm, 94*mm])
story += [P('<b>Matrice default da Pro</b> (prezzi e disponibilità verificati 29/12/2026, fonte operativa il '
            'catalogo): Planning MAI Code 2 Flash, Ricerche Claude Haiku 5.5 fino a 100k input altrimenti '
            'GPT-6 Luna, Programmazione MAI Code 2 candidato da validare con A/B, Debug GPT-6.1 Terra, '
            'Progettazione Claude Sonnet 5.6, con fallback ed escalation per categoria. I vecchi default a '
            'due ruoli sono sostituiti e nessun modello assente dal listino verificato resta default. Preset '
            'Risparmio/Bilanciato/Qualità: tetto task dal minore tra tetto preset e quota del budget giorno; '
            '85% niente Powerful salvo eccezione, 95% stop escalation, 110% giorno soft-lock, 100% mese stop '
            'salvo budget e opt-in overage esplicito.', B),
          P('<b>Catalogo modelli.</b> Versionato e bundled nel VSIX, aggiornamento remoto opzionale via '
            'plans.json: id runtime, display name, provider, categoria, prezzi input/cache/output, soglia '
            'long-context, piani eleggibili, stato GA/ritirato, sostituto consigliato, data verifica. Solo '
            'dati JSON validati, mai codice remoto. Fallback: remoto valido, cache ultimo buono, bundled; '
            'dashboard dichiara fonte e data. Disattiva il fetch con remotePlansEnabled false e il bundled '
            'continua offline. Nome display diverso da id runtime: in model entrano solo nomi verificati dal '
            'runtime VS Code, il resto resta suggerimento testuale.', B),
          P('<b>Settings, migrazione, rollback.</b> Nuovo routerTierModels per provider/piano/categoria/livello. '
            'Le chiavi 0.2.x migrano da sole ai livelli e restano conservate per il rollback. Applicazione '
            'sempre con anteprima diff (piano rilevato, modelli esclusi), conferma, backup, marcatori che '
            'preservano le tue modifiche fuori sezione, rollback e ripristino predefinito annullabili.', B),
          P('<b>Costo per task riuscito e A/B.</b> Dashboard per categoria/modello/piano: tentativi, successi '
            'dichiarati, escalation, crediti totali e crediti per task riuscito, non per richiesta. Sotto 10 '
            'task per cella: campione insufficiente, nessuna raccomandazione. A/B guidato con stesso set, '
            'prompt, contesto e test tra livelli: promozione a default solo se costo per task riuscito minore '
            'e regressioni non superiori.', B),
          P('<b>Ollama cloud separato.</b> Lightweight glm-5.3-flash:cloud, Powerful glm-5.3:cloud o '
            'glm-5.4:cloud, Versatile da catalogo cloud con tools se l\u2019A/B mostra vantaggio. USD stimati '
            'e crediti provider distinti, mai sommati ai crediti Copilot.', B)]
story += callout('VERIFICA REALE SU FREE — CHECKLIST 0.3.0',
                 'Installa copilot-credits-monitor-0.3.0.vsix da Releases o con code --install-extension, '
                 'ricarica la finestra. Poi: 1) status bar Free, non Pro, completions separate; 2) diff piano '
                 'router Free/Auto senza nomi modello forzati e senza modelli locali; 3) agenti Router e tre '
                 'livelli in Copilot Chat, richiesta breve in Auto; 4) handoff chiede conferma; 5) dashboard '
                 'dichiara fonte/data catalogo, bundled attivo con fetch disattivato; 6) rollback ripristina la '
                 'versione precedente con modifiche fuori marcatori intatte.', GREEN)
story += [P('<b>Privacy e sicurezza.</b> Token GitHub dalla sessione VS Code, mai loggato né salvato; PAT e '
            'API key Ollama solo in SecretStorage; SQLite locale solo numeri, mai prompt o codice; nessuna '
            'telemetria; catalogo remoto solo dati validati e disattivabile.', B)]


def build(total):
    global TOTAL; TOTAL = total
    doc = BaseDocTemplate(out, pagesize=A4, leftMargin=15*mm, rightMargin=15*mm,
                          topMargin=18*mm, bottomMargin=20*mm,
                          title='Guida Copilot Credits Monitor — 60s Tech',
                          author='60s Tech')
    frame = Frame(15*mm, 20*mm, W-30*mm, H-38*mm, id='main')
    cover_frame = Frame(15*mm, 42*mm, W-30*mm, H-80*mm, id='cover')
    doc.addPageTemplates([PageTemplate(id='Cover', frames=[cover_frame], onPage=cover),
                          PageTemplate(id='Inner', frames=[frame], onPage=footer)])
    # prima pagina cover, poi template interno
    from reportlab.platypus import NextPageTemplate
    doc.build([NextPageTemplate('Inner')] + story)
    import subprocess, re
    info = subprocess.check_output(['pdfinfo', out], text=True)
    return int(re.search(r'Pages:\s+(\d+)', info).group(1))

TOTAL = int(os.environ.get('CCM_TOTAL', '0'))
pages = build(TOTAL)
if not TOTAL:  # secondo passaggio in processo separato: footer X/Y corretto
    import subprocess, sys
    env = dict(os.environ, CCM_TOTAL=str(pages))
    subprocess.check_call([sys.executable, os.path.abspath(__file__)], env=env)
else:
    print(out, pages, 'pagine', os.path.getsize(out)//1024, 'KB')
