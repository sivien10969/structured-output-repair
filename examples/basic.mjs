import { repairJson } from "../src/index.js";

const modelOutput = `The result is {"users": [{"id": 1, "name": 'Umi'}, {"id": 2, "name": "Siven"}`;

const result = repairJson(modelOutput);

console.log("ok:", result.ok);
console.log("value:", JSON.stringify(result.value, null, 2));
console.log("actions:", result.actions);
console.log("warnings:", result.warnings);
