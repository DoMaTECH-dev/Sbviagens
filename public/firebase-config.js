// Configuração do Firebase — app Web do projeto "sb-turismo".
// Com a apiKey preenchida, o app roda em MODO FIREBASE: usa o Auth
// (e-mail/senha) e o Firestore DIRETO pelo SDK Web, sem Cloud Functions
// (o projeto está no plano Spark, que não permite deploy de funções).
// Enquanto estiver tudo vazio, o app roda em MODO LOCAL: os dados ficam
// guardados no navegador (localStorage) e nenhuma conta é necessária.
window.SB_FIREBASE = {
  apiKey: "AIzaSyAVKtmxlUC_bT8HjL-7VN8MgHwkMR823rk",
  authDomain: "sb-turismo.firebaseapp.com",
  projectId: "sb-turismo",
  storageBucket: "sb-turismo.firebasestorage.app",
  messagingSenderId: "964698308616",
  appId: "1:964698308616:web:09bfaf32e3751c2b8891bd"
};
