const { createDefaultShipDesign,calculateShipDesignStats }=await import(process.cwd()+'/src/data/ShipDesigns.ts')
const { computeWeaponSustainedOutput }=await import(process.cwd()+'/src/game/combatPower.ts')
const arr=['laser_cannon_medium','missile_rack','point_defense_medium','railgun_medium']
let methods=[]
for (let i=0;i<arr.length;i++)for(let j=i;j<arr.length;j++)for(let k of ['laser_cannon','missile_rack_small','point_defense','phase_laser_small','railgun_small']){
const d=createDefaultShipDesign(0,'destroyer');d.weaponModuleIds=[arr[i],arr[j],k].map(m=>'weapon_'+m)
const s=calculateShipDesignStats(d), c=s.combat
const t=(c.maxShield+c.maxArmor+c.maxHull)/computeWeaponSustainedOutput(c.weaponMounts)/60
methods.push({ids:d.weaponModuleIds,minutes:t,alloys:s.cost.alloys,minerals:s.cost.minerals})}
console.log(JSON.stringify(methods))
