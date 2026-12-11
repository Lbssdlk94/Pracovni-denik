import test from 'node:test';import assert from 'node:assert/strict';import {fuelExpenseMarkup,expenseFuelValue,bindFuelExpense} from '../web/office-finance-ui.js';
function fakeForm(vehicleId='car'){
 const fields={fuelType:{value:'',addEventListener(_,f){this.update=f;}},fuelTarget:{value:'',addEventListener(_,f){this.update=f;}},fuelLiters:{value:''},fuelVehicleId:{value:vehicleId},fuelOdometer:{value:''},fuelFull:{checked:false}};
 const hosts={'[data-expense-fuel-fields]':{},'[data-fuel-vehicle-fields]':{}};
 return {elements:fields,querySelector:s=>hosts[s],hosts};
}
test('fuel input chooses active diesel vehicle or machine and gasoline always machine, exact decimal liters',()=>{
 const f=fakeForm();bindFuelExpense(f,{vehicleId:'car'},null);assert.equal(f.hosts['[data-expense-fuel-fields]'].hidden,true);assert.equal(expenseFuelValue(f),undefined);
 f.elements.fuelType.value='diesel';f.elements.fuelType.update();assert.equal(f.elements.fuelTarget.value,'vehicle');assert.equal(f.hosts['[data-fuel-vehicle-fields]'].hidden,false);
 f.elements.fuelLiters.value='25,125';assert.deepEqual(expenseFuelValue(f),{type:'diesel',target:'vehicle',litersMilli:25125,vehicleId:'car',odometer:null,full:false});
 f.elements.fuelTarget.value='machine';f.elements.fuelTarget.update();assert.deepEqual(expenseFuelValue(f),{type:'diesel',target:'machine',litersMilli:25125});
 f.elements.fuelType.value='gasoline';f.elements.fuelType.update();assert.equal(f.elements.fuelTarget.disabled,true);assert.deepEqual(expenseFuelValue(f),{type:'gasoline',target:'machine',litersMilli:25125});
 f.elements.fuelLiters.value='3,0123';assert.throws(()=>expenseFuelValue(f),/desetinnými/);
});
test('diesel requires explicit machine choice without assigned vehicle and approved fuel target stays locked',()=>{
 const f=fakeForm('');bindFuelExpense(f,null,null);f.elements.fuelType.value='diesel';f.elements.fuelType.update();assert.equal(f.elements.fuelTarget.value,'');assert.throws(()=>expenseFuelValue(f),/Vyberte/);
 assert.match(fuelExpenseMarkup(null,null),/value="vehicle" disabled/);
 const approved=fakeForm('car-a');bindFuelExpense(approved,null,{type:'diesel',target:'vehicle',vehicleId:'car-a',litersMilli:1000,odometer:1100,full:true});
 assert.equal(approved.elements.fuelType.disabled,true);assert.equal(approved.elements.fuelTarget.disabled,true);assert.equal(expenseFuelValue(approved).vehicleId,'car-a');
});