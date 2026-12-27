import { local } from "@/providers/local";
import type { Recorded, Setup } from "./recording";

/** The build of llama.cpp that runs the models. */
export const SERVER = {
  build: "b13368",
  url: "https://github.com/ggml-org/llama.cpp/releases/download/b13368/llama-b13368-bin-ubuntu-x64.tar.gz",
  sha256: "20bc773e5520fd593df1cd7f51d9845f4b7e565296fbda940db739727358ba83",
};

export interface OpenModel extends Omit<Setup, "server"> {
  /** What the server calls itself, and the name of the job. */
  id: string;
  label: string;
}

/** The address of one exact version of a file. A branch name in its place would bring another file one day. */
const file = (repository: string, version: string, name: string) => ({
  page: `https://huggingface.co/${repository}`,
  url: `https://huggingface.co/${repository}/resolve/${version}/${name}`,
});

/** Room for the question and a long answer. llama.cpp drops unlikely words by default (--min-p), which no maker asks for. */
const COMMON = "-c 16384 -fa on --min-p 0";

/**
 * The open models on the front page, smallest file first: 4-bit files that fit into the 16 GB of GitHub's free machine.
 * Each runs with the settings that its maker recommends, and may think before it answers when that is how it comes.
 */
export const OPEN_MODELS: OpenModel[] = [
  {
    id: "minicpm5-2b",
    label: "MiniCPM5-2B",
    maker: "OpenBMB",
    licence: "Apache-2.0",
    ...file("openbmb/MiniCPM5-2B-GGUF", "8ad02b786ab81e33d465e1c80562640c55ab2877", "MiniCPM5-2B-Q4_K_M.gguf"),
    bytes: 1561318368,
    sha256: "ec2d5801640099e97d8d7e8003ad4d81f336e757811f03a26173dddf386602fd",
    options: `${COMMON} --temp 1 --top-p 0.95 --top-k 0 --reasoning on`,
    thinks: true,
  },
  {
    id: "nemotron-3.5-bolt-e2b",
    label: "Nemotron 3.5 Bolt E2B",
    maker: "NVIDIA",
    licence: "OpenMDW-1.1",
    ...file("nvidia/NVIDIA-Nemotron-3.5-Bolt-E2B-2GB", "2d9e14bfc11f514814d65fd3c1f7126ded6cc524", "Nemotron-3.5-Bolt-E2B-Q4_K_M.gguf"),
    bytes: 4094252352,
    sha256: "ca72b685d193c997f7a118aa00d95bf82b6ca69de7b91e540b4b602ac570c014",
    options: `${COMMON} --temp 1 --top-p 0.95 --top-k 64 --reasoning on`,
    thinks: true,
  },
  {
    id: "ling-3.0-tiny",
    label: "Ling-3.0-tiny",
    maker: "inclusionAI",
    licence: "MIT",
    ...file("inclusionAI/Ling-3.0-tiny-GGUF", "01b850e29ed5b44e2b810160ff980a9bb353296f", "Ling-3.0-tiny-Q4_K_M.gguf"),
    bytes: 4823894944,
    sha256: "246d67d45f5b0c7447ca0ce0bdb8b46b8a47b593c5068635dc16422c051d7be9",
    options: `${COMMON} --temp 1 --top-p 0.95 --top-k 20 --reasoning on`,
    thinks: true,
  },
  {
    id: "nemotron-3.5-bolt-e4b",
    label: "Nemotron 3.5 Bolt E4B",
    maker: "NVIDIA",
    licence: "OpenMDW-1.1",
    ...file("nvidia/NVIDIA-Nemotron-3.5-Bolt-E4B-4GB", "f42033d1f1cbbb6c01610ee05d33644e7a611f49", "Nemotron-3.5-Bolt-E4B-Q4_K_M.gguf"),
    bytes: 6180446624,
    sha256: "813360d24b7a366bd376f6ad479d4064d33c00568a9ca69eee514832f31f6514",
    options: `${COMMON} --temp 1 --top-p 0.95 --top-k 64 --reasoning on`,
    thinks: true,
  },
  {
    id: "minicpm5-15b-a2.5b",
    label: "MiniCPM5-15B-A2.5B",
    maker: "OpenBMB",
    licence: "Apache-2.0",
    ...file("openbmb/MiniCPM5-15B-A2.5B-GGUF", "b88a7997e986940c7c55bb6f584ff73d2322ae66", "MiniCPM5-15B-A2.5B-Q4_K_M.gguf"),
    bytes: 9115883936,
    sha256: "658e7b698a9ad0a7bd061b9a676a48c5c6acc0cf8bb98e327d6b3c8b306cf523",
    options: `${COMMON} --temp 1 --top-p 0.95 --top-k 0 --reasoning on`,
    thinks: true,
  },
  {
    id: "gpt-oss-20b",
    label: "gpt-oss-20b",
    maker: "OpenAI",
    licence: "Apache-2.0",
    ...file("ggml-org/gpt-oss-20b-GGUF", "41e8a94d15d62070b36cf4553a0250717ecf46b8", "gpt-oss-20b-MXFP4.gguf"),
    bytes: 12109566624,
    sha256: "27cd6c432c7672cb812a92f611cf3ba7bbc35928262bb1e1253ff4ee6ae35901",
    options: `${COMMON} --temp 1 --top-p 1 --top-k 0 --reasoning-effort medium`,
    thinks: true,
  },
];

/** What the workflow is told about a model, to load it and its server and to check both files. */
export const jobOf = ({ id, label, url, sha256, options }: OpenModel) => ({ id, label, url, sha256, options, server: SERVER });

export function openTarget({ id, label, ...setup }: OpenModel): Recorded {
  return { id: `${local.id}/${id}`, provider: local, model: id, label, setup: { ...setup, server: SERVER.build } };
}
