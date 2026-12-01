import { useState, useEffect, useRef } from "react";
import { collection, getDocs, limit, query, where } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { onIdTokenChanged, signOut, GoogleAuthProvider, signInWithPopup } from "firebase/auth";
import { toast } from "sonner";
import { playSuccessSound, playErrorSound } from "@/lib/utils";
import { unregisterPushToken } from "@/lib/pushNotifications";

export function useAuth() {
  const [user, setUser] = useState<any | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    const unsubscribe = onIdTokenChanged(auth, async (firebaseUser) => {
      if (!firebaseUser) {
        localStorage.removeItem("obras_user");
        localStorage.removeItem("obras_token");
        if (mounted.current && auth.currentUser === null) {
          setUser(null);
          setIsLoading(false);
        }
        return;
      }

      try {
        const [tokenResult, profileSnapshot] = await Promise.all([
          firebaseUser.getIdTokenResult(),
          firebaseUser.email
            ? getDocs(
                query(
                  collection(db, "users"),
                  where("email", "==", firebaseUser.email),
                  limit(1),
                ),
              )
            : Promise.resolve(null),
        ]);
        const profile = profileSnapshot?.docs[0]?.data() ?? {};
        const claims = tokenResult.claims;
        const claimedRole =
          typeof claims.role === "string" ? claims.role : undefined;
        const claimedPages = Array.isArray(claims.allowedPages)
          ? claims.allowedPages.filter(
              (page): page is string => typeof page === "string",
            )
          : undefined;

        if (!mounted.current || auth.currentUser?.uid !== firebaseUser.uid) return;

        setUser({
          id: firebaseUser.uid,
          uid: firebaseUser.uid,
          name:
            (typeof profile.name === "string" && profile.name) ||
            firebaseUser.displayName ||
            firebaseUser.email?.split("@")[0] ||
            "Usuário",
          email: firebaseUser.email,
          role: claimedRole || "user",
          allowedPages: claimedPages || [],
          avatar: firebaseUser.photoURL,
          signature: typeof profile.signature === "string" ? profile.signature : undefined,
        });
      } catch (error) {
        console.error("Falha ao carregar o perfil autenticado.", error);
        if (mounted.current && auth.currentUser?.uid === firebaseUser.uid) {
          setUser({
            id: firebaseUser.uid,
            uid: firebaseUser.uid,
            name: firebaseUser.displayName || firebaseUser.email?.split("@")[0] || "Usuário",
            email: firebaseUser.email,
            role: "user",
            allowedPages: [],
            avatar: firebaseUser.photoURL,
          });
        }
      } finally {
        if (mounted.current && auth.currentUser?.uid === firebaseUser.uid) {
          setIsLoading(false);
        }
      }
    });
    return () => {
      mounted.current = false;
      unsubscribe();
    };
  }, []);

  const logout = async () => {
    try {
      try {
        await unregisterPushToken();
      } catch (error) {
        console.error("Falha ao remover o dispositivo das notificações.", error);
      }
      await signOut(auth);
      localStorage.removeItem("obras_user");
      localStorage.removeItem("obras_token");
      setUser(null);
      
      playSuccessSound();
      toast.success("Sessão encerrada com sucesso");
      
      setTimeout(() => {
        window.location.href = "/login"; // Redirecionamento forçado para garantir limpeza de estado
      }, 1000);
    } catch (error) {
      console.error("Erro ao sair:", error);
    }
  };

  const loginWithGoogle = async () => {
    const provider = new GoogleAuthProvider();
    try {
      await signInWithPopup(auth, provider);
      playSuccessSound();
      toast.success("Login realizado com sucesso");
    } catch (error) {
      console.error("Erro no login com Google:", error);
      playErrorSound();
      toast.error("Falha ao realizar login", { description: "Tente novamente." });
      throw error;
    }
  };

  return {
    user,
    isLoading,
    loading: isLoading, // Alias para compatibilidade com App.tsx
    isAuthenticated: !!user, // Alias para compatibilidade com App.tsx
    logout,
    loginWithGoogle
  };
}