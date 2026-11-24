import type { MockAiSuggestion } from "../types/ai";

// Handwritten prototype examples, not responses from an AI service.
export const mockAiSuggestions: Readonly<Record<string, MockAiSuggestion>> = {
  "booking-katrine": {
    id: "ai-booking-katrine-v1",
    conversationId: "booking-katrine",
    replies: {
      short:
        "Jeg undersøger pris og ledig kapacitet til fredag og vender tilbage med et tilbud.",
      normal:
        "Tak for din besked. Jeg undersøger priser og ledig kapacitet den 20. november og vender tilbage med et konkret tilbud.",
      detailed:
        "Tak for din besked om arrangementet for 25 personer fredag den 20. november. Jeg undersøger ledig kapacitet og en samlet pris, herunder hvad der er inkluderet. Jeg vender tilbage med et konkret tilbud, når oplysningerne er bekræftet.",
    },
    context: [
      "Katrine spørger om et arrangement for 25 personer fredag den 20. november.",
      "Der er tidligere svaret, at mulighederne undersøges. Seneste besked efterspørger et tilbud.",
    ],
    review: "Pris og ledig kapacitet er ikke bekræftet.",
  },
  "meeting-martin": {
    id: "ai-meeting-martin-v1",
    conversationId: "meeting-martin",
    replies: {
      short:
        "Tak for din henvendelse. Jeg undersøger muligheden for et kort møde og vender tilbage med forslag til tidspunkter.",
      normal:
        "Tak for din henvendelse om et muligt samarbejde. Jeg undersøger muligheden for et kort møde og vender tilbage med forslag til tidspunkter. Har du et bestemt emne, du gerne vil drøfte?",
      detailed:
        "Tak for din henvendelse om et muligt samarbejde om lokale erhvervsarrangementer. Jeg undersøger, hvornår vi kan finde tid til et kort møde, og vender tilbage med forslag. Du må gerne sende et par ord om det samarbejde, du har i tankerne, så vi kan forberede os.",
    },
    context: [
      "Martin har skrevet via LinkedIn og spurgt om muligheden for et kort møde.",
      "Samtalens emne er samarbejde om lokale erhvervsarrangementer.",
    ],
    review: "Mødetidspunkter og tilgængelighed skal afklares.",
  },
  "prices-sofie": {
    id: "ai-prices-sofie-v1",
    conversationId: "prices-sofie",
    replies: {
      short:
        "Tak for din interesse. Jeg finder en opdateret prisoversigt til dig.",
      normal:
        "Tak for din interesse i vores mødepakker. Jeg finder en opdateret prisoversigt til dig. Hvor mange personer drejer det sig om, og har du en bestemt dato i tankerne?",
      detailed:
        "Tak for din interesse i vores mødepakker. Jeg finder en opdateret oversigt over priser og indhold, så du kan sammenligne mulighederne. Skriv gerne antal deltagere, ønsket dato og eventuelle ønsker til forplejning, så vi kan finde den relevante løsning.",
    },
    context: [
      "Sofie spørger via Instagram, hvor priserne kan findes.",
      "Der er ikke oplyst antal deltagere, dato eller konkrete priser i samtalen.",
    ],
    review: "Kontrollér den aktuelle prisoversigt før du svarer.",
  },
  "dates-peter": {
    id: "ai-dates-peter-v1",
    conversationId: "dates-peter",
    replies: {
      short:
        "Jeg undersøger ledige datoer i december. Hvilke dage og hvor mange deltagere har I i tankerne?",
      normal:
        "Tak for din besked om et julearrangement. Jeg undersøger ledige datoer i december. Hvilke dage og hvor mange deltagere har I i tankerne?",
      detailed:
        "Tak for din besked om et julearrangement i december. Jeg undersøger mulighederne, men har endnu ikke bekræftet ledige datoer. Send gerne et par ønskede dage, antal deltagere og ønsker til arrangementet, så vi kan afklare, hvad der passer bedst.",
    },
    context: [
      "Peter har via Messenger spurgt, om der er ledige datoer i december.",
      "Ingen dato eller kapacitet er bekræftet i den fiktive samtale.",
    ],
    review: "Ledige datoer og antal pladser er ikke bekræftet.",
  },
  "time-anna": {
    id: "ai-time-anna-v1",
    conversationId: "time-anna",
    replies: {
      short:
        "Jeg undersøger det aftalte tidspunkt for rundvisningen og vender tilbage med en bekræftelse.",
      normal:
        "Tak for din besked. Jeg undersøger det aftalte tidspunkt for rundvisningen og vender tilbage med en bekræftelse. Jeg vil gerne sikre, at du får den korrekte tid.",
      detailed:
        "Tak for din besked om tidspunktet for rundvisningen. Jeg kontrollerer aftalen og vender tilbage med en bekræftelse, så du får den korrekte tid. Hvis du har en tidligere aftalebesked, må du gerne sende den, så vi kan afstemme oplysningerne.",
    },
    context: [
      "Anna beder via WhatsApp om at få et tidspunkt bekræftet.",
      "Samtalens emne er en rundvisning. Det konkrete tidspunkt fremgår ikke.",
    ],
    review: "Bekræft tidspunktet i aftalen før afsendelse.",
  },
  "call-thomas": {
    id: "ai-call-thomas-v1",
    conversationId: "call-thomas",
    replies: {
      short:
        "Jeg undersøger, hvornår jeg kan ringe tilbage. Hvornår passer det dig bedst?",
      normal:
        "Tak for din besked. Jeg undersøger, hvornår jeg kan ringe tilbage. Er der et tidspunkt, der passer dig særligt godt?",
      detailed:
        "Tak for din besked om en telefonisk opfølgning. Jeg undersøger, hvornår jeg kan ringe tilbage, så vi kan finde et tidspunkt, der passer os begge. Send gerne et par tidspunkter, og hvad samtalen skal dreje sig om.",
    },
    context: [
      "Thomas spørger i eksemplet på en SMS-samtale, hvornår der kan ringes tilbage.",
      "Der er ikke aftalt et tidspunkt.",
    ],
    review: "Kontrollér muligheden for at ringe. SMS er en eksempelkanal.",
  },
  "thanks-louise": {
    id: "ai-thanks-louise-v1",
    conversationId: "thanks-louise",
    replies: {
      short:
        "Tak for din fine tilbagemelding. Det glæder os, at workshoppen fungerede godt.",
      normal:
        "Tak for din fine tilbagemelding. Det glæder os, at både lokalet og forplejningen fungerede godt til workshoppen. I er velkomne til at kontakte os igen.",
      detailed:
        "Tak for din fine tilbagemelding efter workshoppen. Det glæder os, at både lokalet og forplejningen fungerede godt for jer. Vi sætter pris på, at du tog dig tid til at skrive, og I er velkomne til at kontakte os, hvis I planlægger et nyt arrangement.",
    },
    context: [
      "Louise har takket for en workshop og nævnt lokale og forplejning positivt.",
      "Samtalen er behandlet. Dette er et valgfrit opfølgende svar.",
    ],
    review:
      "Samtalen er allerede behandlet. Vurdér, om et ekstra svar er relevant.",
  },
  "receipt-emil": {
    id: "ai-receipt-emil-v1",
    conversationId: "receipt-emil",
    replies: {
      short:
        "Jeg håber, programmet kom godt frem. Skriv endelig, hvis du har spørgsmål.",
      normal:
        "Jeg håber, programmet fra netværksmødet kom godt frem. Skriv endelig, hvis du har spørgsmål til materialet. Tak for din deltagelse.",
      detailed:
        "Jeg håber, programmet fra netværksmødet kom godt frem. Du er velkommen til at skrive, hvis der er noget i materialet, du gerne vil have uddybet. Tak for din deltagelse og interesse i arrangementet.",
    },
    context: [
      "Emil bad om programmet fra et netværksmøde via LinkedIn.",
      "Der findes allerede et udgående svar med programmet i historikken. Forslaget er kun en mulig opfølgning.",
    ],
    review: "Der er allerede svaret. Kontrollér, at opfølgningen er nødvendig.",
  },
};
