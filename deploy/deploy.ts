import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;
  const d = await deploy("FaceValue", { from: deployer, log: true });
  console.log(`FaceValue contract: `, d.address);
};
export default func;
func.id = "deploy_facevalue";
func.tags = ["FaceValue"];
