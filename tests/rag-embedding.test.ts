import assert from "assert";
import fs from "fs";
import path from "path";

// Simple env loader for .env.local in test environment
try {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx > 0) {
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  }
} catch {
  // Ignore
}

import { getGeminiConfig } from "../src/lib/geminiConfig";
import { generateEmbedding, EmbeddingError } from "../src/services/rag/embeddingService";
import { RagChunk } from "../src/models/RagChunk";

async function runTests() {
  console.log("==================================================");
  console.log("RAG Embedding Service & Schema Verification Test");
  console.log("==================================================\n");

  // TEST 1: Gemini Configuration Loading
  console.log("[Test 1] Gemini Configuration Loading");
  {
    const config = getGeminiConfig();
    assert.ok(config.model, "GEMINI_MODEL should have a default or configured value");
    assert.strictEqual(config.model, "gemini-3.5-flash-lite", "Default/configured model should be gemini-3.5-flash-lite");
    assert.strictEqual(config.fallbackModel, "gemini-3.1-flash-lite", "Fallback model should be gemini-3.1-flash-lite");
    assert.ok(config.embeddingModel, "Embedding model should be configured");
    assert.ok(config.embeddingDimensions > 0, "Embedding dimensions should be configured");
    console.log(`  ✓ Gemini configuration successfully loaded: ${config.model} (fallback: ${config.fallbackModel}), embedding: ${config.embeddingModel} (${config.embeddingDimensions}d)`);
  }

  // TEST 2: Invalid API Key Rejection with Clear Error
  console.log("\n[Test 2] Invalid API Key Rejection");
  {
    let errorCaught: EmbeddingError | null = null;
    try {
      await generateEmbedding("Test text for embedding", {
        apiKey: "INVALID_DUMMY_KEY_FOR_TEST_ONLY_12345",
      });
    } catch (err: any) {
      if (err instanceof EmbeddingError) {
        errorCaught = err;
      } else {
        throw new Error(`Expected EmbeddingError, got: ${err}`);
      }
    }

    assert.ok(errorCaught !== null, "Calling with an invalid API key must throw an EmbeddingError");
    assert.ok(
      errorCaught.errorCode === "INVALID_API_KEY" ||
        errorCaught.errorCode === "API_ERROR" ||
        errorCaught.message.toLowerCase().includes("api key") ||
        errorCaught.message.toLowerCase().includes("invalid"),
      `Error must clearly indicate API key or authentication failure. Got message: ${errorCaught.message}`
    );
    console.log("  ✓ Invalid API key rejected with clear error message:", errorCaught.message);
  }

  // TEST 3: Empty Text Rejection
  console.log("\n[Test 3] Empty Text Rejection");
  {
    let errorCaught: EmbeddingError | null = null;
    try {
      await generateEmbedding("   ");
    } catch (err: any) {
      if (err instanceof EmbeddingError) {
        errorCaught = err;
      }
    }

    assert.ok(errorCaught !== null, "Calling with whitespace/empty string must throw");
    assert.strictEqual(errorCaught.errorCode, "INVALID_INPUT");
    console.log("  ✓ Empty text rejected with INVALID_INPUT error");
  }

  // TEST 4: Live Gemini Embedding Call & Dimensions Verification (using environment key)
  console.log("\n[Test 4] Live Gemini Embedding Call & Dimensions");
  {
    const config = getGeminiConfig();
    if (config.apiKey && config.apiKey !== "your_gemini_api_key_here") {
      const textToEmbed = "Master of Computer Applications NIRF departmental score simulation parameters.";
      const result = await generateEmbedding(textToEmbed);

      assert.ok(Array.isArray(result.embedding), "Result must contain embedding array");
      assert.ok(result.embedding.length > 0, "Embedding array must not be empty");
      assert.strictEqual(result.dimensions, result.embedding.length, "Reported dimensions must match array length");
      assert.ok(result.dimensions > 0, "Dimensions must be positive");
      assert.ok(result.model.includes("embedding"), "Model name should be recorded");

      console.log(`  ✓ Live embedding successfully generated with ${result.dimensions} dimensions using '${result.model}'`);
    } else {
      console.log("  - Live API call skipped (no active GEMINI_API_KEY in environment)");
    }
  }

  // TEST 5: RagChunk Mongoose Schema Integrity
  console.log("\n[Test 5] RagChunk Mongoose Schema Verification");
  {
    const schemaPaths = Object.keys(RagChunk.schema.paths);
    const requiredFields = [
      "cycleId",
      "sourceType",
      "sourceId",
      "accessLevel",
      "chunkText",
      "metadata",
      "embedding",
      "embeddingModel",
      "embeddingDimensions",
      "isStale",
      "createdAt",
      "updatedAt",
    ];

    for (const field of requiredFields) {
      assert.ok(schemaPaths.includes(field), `RagChunk schema must include '${field}' field`);
    }

    assert.strictEqual(RagChunk.collection.name, "rag_chunks", "Collection name must be 'rag_chunks'");
    console.log("  ✓ All 12 required fields and collection name verified on RagChunk schema");
  }

  console.log("\n==================================================");
  console.log("All RAG Foundation Tests Passed Successfully!");
  console.log("==================================================");
}

runTests().catch((err) => {
  console.error("FATAL ERROR IN RAG TEST:", err);
  process.exit(1);
});
