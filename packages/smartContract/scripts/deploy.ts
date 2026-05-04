import { ethers, network } from "hardhat";

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("Network:   ", network.name);
  console.log("Deployer:  ", deployer.address);
  console.log("Balance:   ", ethers.formatEther(await ethers.provider.getBalance(deployer.address)), "ETH");

  const name        = process.env["TOKEN_NAME"]     ?? "Confidential Token";
  const symbol      = process.env["TOKEN_SYMBOL"]   ?? "cTKN";
  const contractUri = process.env["CONTRACT_URI"]   ?? "";
  const owner       = process.env["TOKEN_OWNER"]    ?? deployer.address;

  console.log("\nDeploying ConfidentialToken...");
  console.log("  name:    ", name);
  console.log("  symbol:  ", symbol);
  console.log("  owner:   ", owner);

  const ConfidentialToken = await ethers.getContractFactory("ConfidentialToken");
  const token = await ConfidentialToken.deploy(name, symbol, contractUri, owner);
  await token.waitForDeployment();

  const tokenAddress = await token.getAddress();
  console.log("\nConfidentialToken deployed to:", tokenAddress);

  if (network.name === "sepolia") {
    console.log("\nVerify on Etherscan:");
    console.log(
      `  npx hardhat verify --network sepolia ${tokenAddress}` +
      ` "${name}" "${symbol}" "${contractUri}" ${owner}`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
