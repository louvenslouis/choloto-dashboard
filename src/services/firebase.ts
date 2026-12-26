import { initializeApp } from "firebase/app";
import config from "../../shared/firebase.json";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  type User,
} from "firebase/auth";
import {
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from "firebase/firestore";
const app = initializeApp({
  apiKey: config.apiKey,
  authDomain: "choloto-6aa5b.firebaseapp.com",
  projectId: config.projectId,
  storageBucket: "choloto-6aa5b.firebasestorage.app",
  messagingSenderId: "934080509989",
  appId: "1:934080509989:web:3c903c43f4894c904f27cc",
});
export const auth = getAuth(app);
export function adminCallableUrl(name: string, region: string) {
  return `https://${region}-${app.options.projectId}.cloudfunctions.net/${name}`;
}
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager(),
    cacheSizeBytes: 50 * 1024 * 1024,
  }),
});
export async function isAdministrator(user: User) {
  const token = await user.getIdTokenResult();
  return (
    token.claims.admin === true ||
    user.email?.toLowerCase() === config.adminEmail
  );
}
export async function login() {
  const result = await signInWithPopup(auth, new GoogleAuthProvider());
  if (!(await isAdministrator(result.user))) {
    await logout();
    throw new Error("Accès administrateur requis.");
  }
}
export async function logout() {
  await signOut(auth);
}
