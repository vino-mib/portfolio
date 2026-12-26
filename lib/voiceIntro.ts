export type VoiceChapter = {
  id: string;
  label: string;
  href: string;
  text: string;
};

export const voiceIntroChapters: VoiceChapter[] = [
  {
    id: "intro",
    label: "Intro",
    href: "#about",
    text: "Hi there! I'm Vinothkumar Chandrasekaran — Lead Software Engineer at Epam Anywhere, based in Chennai. For 16 years, I've loved building high-performance web apps, event-driven cloud systems, and exciting GenAI platforms that scale beautifully. My core expertise spans React, Angular, Node.js, FastAPI, AWS, and Generative AI.",
  },
  {
    id: "recent-work",
    label: "Recent Work",
    href: "#projects",
    text: "In my recent projects at Epam Anywhere, I've designed and delivered AI-powered platforms, including an intelligent drug-discovery solution for Bayer and a multi-tenant, RAG-based AI chatbot for Syncron's products.",
  },
  {
    id: "leadership",
    label: "Leadership",
    href: "#experience",
    text: "Beyond hands-on development, I bring strong experience in solution design, technical leadership, system scalability, and cross-functional collaboration.",
  },
  {
    id: "connect",
    label: "Connect",
    href: "#contact",
    text: "I'd love for you to explore the projects below, dive into my skills and experience, or jump straight to contact. I would love to connect soon! Let's build something great together! Cheers!",
  },
];
