# Sistema de Controle de Obras (Obra360)       

> **Nota:** Este projeto está configurado para deploy no Vercel.

Sistema para gestão financeira e física de obras, com foco em controle de Capex/Opex e ativos imobilizados.

## Funcionalidades Principais     
  
- **Dashboard**: Visão consolidada de orçamento vs realizado.
- **Obras**: Cadastro e fluxo de aprovação de projetos.
- **Budgets**: Gestão orçamentária detalhada.
- **Ativos**: Controle de ativos em andamento e cálculo de depreciação.
- **Inventário**: Agendamento e realização de inventário físico.

## Stack Tecnológica

- **Frontend**: React, Vite, TypeScript, Tailwind CSS, Shadcn/ui
- **Backend**: Node.js, Express, tRPC
- **Banco de Dados**: Firebase Firestore

## Desenvolvimento local

1. Instale as dependências do aplicativo com `yarn`.
2. Instale as dependências das Cloud Functions com `npm install --prefix functions`.
3. Execute `yarn dev:emulated` para iniciar o servidor junto aos emuladores Auth, Firestore e Functions usando o projeto fictício `demo-oba-fase0`.
4. Crie uma conta de teste sintética no Auth Emulator. Contas do Firebase real não são copiadas para o emulador.
5. Execute `yarn run check`, `yarn test`, `yarn test:functions` e `yarn build` para validar as alterações.

Não configure credenciais do Firebase de produção para desenvolvimento. A integração de push fica desativada no modo de desenvolvimento, pois o Firebase não oferece um emulador de entrega FCM.

## Notificações push

O PWA mostra a opção de ativação quando aberto como aplicativo instalado. A permissão do navegador é solicitada somente após o usuário clicar em **Ativar notificações**. Em produção, configure `VITE_FIREBASE_VAPID_KEY` no ambiente de build do Vercel e implante as Cloud Functions após revisar as regras Firestore para manter `pushTokens` inacessível diretamente aos clientes. Não faça deploy de regras presumidas: o aplicativo ainda usa acesso direto do cliente às demais coleções.

## Google Maps

As telas de mapa usam `VITE_FRONTEND_FORGE_API_KEY`; o build também aceita o nome legado `FRONTEND_FORGE_API_KEY`. Para desenvolvimento local, configure uma dessas variáveis no `.env` da raiz e reinicie o servidor Vite. No Vercel, confirme que `FRONTEND_FORGE_API_KEY` está habilitada para o ambiente do deploy e faça um novo deploy; alterações de variáveis só entram no bundle após o build. A chave é enviada ao navegador: restrinja-a por HTTP referrer aos domínios do sistema, habilite a Maps JavaScript API e configure o faturamento no Google Cloud. Nunca use uma chave de serviço Firebase nessa variável.

## Rotação de credenciais

Se uma credencial Firebase for exposta, revogue a credencial comprometida no console do Firebase/Google Cloud, gere uma nova quando aplicável e atualize o armazenamento de segredos do ambiente de execução. Atualize os ambientes afetados e verifique os logs sem copiar valores de credenciais. Nunca inclua arquivos `.env` ou chaves de serviço no Git, em logs ou em tickets.