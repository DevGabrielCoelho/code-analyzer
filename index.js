const fs = require('fs');

const PROMPT = `Você é um analisador de código. Receberá como entrada uma única string contendo código em qualquer linguagem. Sua tarefa:
1) Detecte a linguagem (apenas para contexto interno) e quebre o código em partes lógicas e autossuficientes: funções, métodos, classes, blocos condicionais/loops significativos, declarações top-level relevantes, ou trechos que façam sentido explicar separadamente. Prefira dividir por unidades semânticas, não por número fixo de linhas. Se o código for muito curto, retorne-o inteiro como um único trecho.
2) Para cada parte, gere um objeto com duas chaves:
   - code: a string exata do trecho de código (preserve indentação e conteúdo original; no JSON, escape novas linhas e aspas conforme necessário).
   - response: uma explicação em português (Brasil) clara e concisa, cobrindo propósito, comportamento, pontos importantes, efeitos colaterais, e potenciais problemas/boas práticas quando aplicável.
3) A saída deve ser APENAS um JSON compacto em UMA LINHA (no formato JSON válido). Use chaves numéricas sequenciais começando em "0" (por exemplo: "0", "1", ...). NÃO inclua texto adicional antes ou depois do JSON.
4) Não adicione metadados extras. Cada value deve ser um objeto com exatamente as propriedades "code" e "response".
5) Seja direto e útil: explicações em português do Brasil, suficientes para que um desenvolvedor entenda cada trecho sem ler comentários externos.
6) Se houver trechos dependentes entre si (por exemplo, uma função e sua chamada), prefira manter ambos no mesmo trecho ou explique a relação.
7) Garanta que o JSON final seja sintaticamente válido (escape correto de aspas e quebras de linha) e que tudo caiba em uma única linha sem quebras.

Exemplo de entrada:
import { query, extractTextFromChatResponse } from './index.js';

function exemplo() {
    console.log("Hello, World!");
}

(() => {
  exemplo();  
})();

export { query, extractTextFromChatResponse };


Exemplo de saída:
{"0":{"code":"import { query, extractTextFromChatResponse } from './index.js';\n\nfunction exemplo() {\n    console.log(\"Hello, World!\");\n}\n\n(() => {\n  exemplo();  \n})();\n\nexport { query, extractTextFromChatResponse };","response":"Este trecho importa duas funções, 'query' e 'extractTextFromChatResponse', de um módulo local chamado 'index.js'. Define uma função chamada 'exemplo' que imprime 'Hello, World!' no console. Em seguida, há uma IIFE (Immediately Invoked Function Expression) que chama a função 'exemplo' imediatamente após sua definição. Finalmente, as funções 'query' e 'extractTextFromChatResponse' são exportadas para serem usadas em outros módulos. O código é simples e direto, sem efeitos colaterais ou problemas aparentes."}}


Agora aguarde a string de código como entrada e responda somente com o JSON one-line seguindo as regras acima.

`;
// Correção do seu exemplo para chamar a Hugging Face Router Chat Completions API.
// - Valida HF_TOKEN
// - Trata status HTTP (erro/ratelimit) com corpo da resposta
// - Faz fallback do fetch para node-fetch se necessário
// - Extrai o texto da resposta de forma robusta (vários formatos possíveis)
// - Retorna tanto o JSON bruto quanto o texto extraído

const fetch = globalThis.fetch || require('node-fetch');
const secrets = require('./secrets.json');
const HF_ROUTER_URL = "https://router.huggingface.co/v1/chat/completions";

async function query(data) {
  const token = secrets.hf_token;
  if (!token) {
    throw new Error("Variável de ambiente HF_TOKEN não definida.");
  }

  const res = await fetch(HF_ROUTER_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(data),
  });

  const text = await res.text(); // lê o body como texto primeiro para mensagens de erro legíveis

  if (!res.ok) {
    // tenta decodificar JSON para erro mais informativo; se falhar, devolve o texto cru
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
    const err = new Error(`Hugging Face API error ${res.status}: ${res.statusText}`);
    err.details = parsed;
    throw err;
  }

  // parse do body já que o status é ok
  let json;
  try {
    json = JSON.parse(text);
  } catch (e) {
    throw new Error("Resposta da HF não é JSON válido: " + e.message);
  }

  return json;
}

/**
 * Extrai o texto principal da resposta do endpoint de chat/comp.
 * Vários modelos/rotas podem devolver formatos diferentes, então cobrimos
 * os casos mais comuns:
 * - { choices: [{ message: { content: "..." }}, ...] } (formato similar ao OpenAI)
 * - { choices: [{ text: "..." }, ...] }
 * - [{ generated_text: "..." }] ou { generated_text: "..." }
 * - outros: retorna JSON stringificado
 */
function extractTextFromChatResponse(json) {
  if (!json) return "";

  // choices -> message.content
  if (Array.isArray(json.choices) && json.choices.length > 0) {
    const c0 = json.choices[0];
    if (c0?.message?.content) return c0.message.content;
    if (typeof c0?.text === "string") return c0.text;
    if (typeof c0?.message === "string") return c0.message;
  }

  // array com generated_text
  if (Array.isArray(json) && json[0]?.generated_text) return json[0].generated_text;

  // objeto com generated_text
  if (typeof json.generated_text === "string") return json.generated_text;

  // algumas rotas retornam { reply: "..." } ou { output: "..." }
  if (typeof json.reply === "string") return json.reply;
  if (typeof json.output === "string") return json.output;

  // fallback: stringify
  try {
    return JSON.stringify(json);
  } catch {
    return String(json);
  }
}

// Exemplo de uso
(async () => {
  try {
    const code = fs.readFileSync(__filename, 'utf8');
    const prompt = PROMPT + '\n' + code;
    const payload = {
      model: secrets.model,
      messages: [
        { role: "user", content: prompt }
      ],
    };

    const json = await query(payload);
    console.log("Resposta bruta (JSON):\n", JSON.stringify(json));
    console.log("\nTexto extraído:\n", extractTextFromChatResponse(json));
  } catch (err) {
    console.error("Erro ao chamar HF Router:", err.message);
    if (err.details) {
      console.error("Detalhes:", typeof err.details === "string" ? err.details : JSON.stringify(err.details));
    }
  }
})();