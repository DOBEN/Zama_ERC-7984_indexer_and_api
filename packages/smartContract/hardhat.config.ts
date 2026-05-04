import "@nomicfoundation/hardhat-toolbox";
import "@fhevm/hardhat-plugin";
import * as dotenv from "dotenv";
import "@fhevm/hardhat-plugin";
import type { HardhatUserConfig } from "hardhat/config";

dotenv.config();

const deployerKey = process.env["DEPLOYER_PRIVATE_KEY"];

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.29",
    settings: {
      optimizer: { enabled: true, runs: 200 },
      evmVersion: "cancun",
    },
  },

  networks: {
    sepolia: {
      url: process.env["SEPOLIA_RPC_URL"] ?? "https://rpc.sepolia.org",
      accounts: deployerKey ? [deployerKey] : [],
      chainId: 11155111,
    },
    localhost: {
      url: "http://127.0.0.1:8545",
    },
  },

  etherscan: {
    apiKey: process.env["ETHERSCAN_API_KEY"] ?? "",
  },

  typechain: {
    outDir: "types",
    target: "ethers-v6",
  },

  gasReporter: {
    enabled: process.env["REPORT_GAS"] === "true",
  },
};

export default config;
