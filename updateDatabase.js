// backend/updateDatabase.js

const { MongoClient } = require('mongodb');
const cron = require('node-cron');

// Paste your MongoDB connection string here
const uri = "mongodb+srv://furiousonedashboard:MRbe%40st456@furious-one.p1diydc.mongodb.net/?retryWrites=true&w=majority&appName=Furious-One";
const client = new MongoClient(uri);

async function updateAllData() {
  console.log('Starting to fetch and update all F1 data...');

  try {
    await client.connect();
    const database = client.db("f1_data");

    const driverApiUrl = 'https://api.jolpi.ca/ergast/f1/current/driverStandings.json';
    const constructorApiUrl = 'https://api.jolpi.ca/ergast/f1/current/constructorStandings.json';
    const scheduleApiUrl = 'https://api.jolpi.ca/ergast/f1/current.json';
    const circuitsApiUrl = 'https://api.jolpi.ca/ergast/f1/current/circuits.json';

    const [
      driverResponse,
      constructorResponse,
      scheduleResponse,
      circuitsResponse,
    ] = await Promise.all([
      fetch(driverApiUrl),
      fetch(constructorApiUrl),
      fetch(scheduleApiUrl),
      fetch(circuitsApiUrl),
    ]);

    // --- Update Drivers Collection ---
    const driverData = await driverResponse.json();
    const driverStandings = driverData.MRData.StandingsTable.StandingsLists[0].DriverStandings;
    const formattedDrivers = driverStandings.map(standing => ({
      name: `${standing.Driver.givenName} ${standing.Driver.familyName}`,
      team: standing.Constructors[0].name,
      points: standing.points,
    }));
    await database.collection("drivers").deleteMany({});
    await database.collection("drivers").insertMany(formattedDrivers);

    // --- Update Constructors Collection ---
    const constructorData = await constructorResponse.json();
    const constructorStandings = constructorData.MRData.StandingsTable.StandingsLists[0].ConstructorStandings;
    const formattedConstructors = constructorStandings.map(standing => ({
      name: standing.Constructor.name,
      nationality: standing.Constructor.nationality,
      points: standing.points
    }));
    await database.collection("constructors").deleteMany({});
    await database.collection("constructors").insertMany(formattedConstructors);
    
    // --- Update Circuits Collection ---
    const circuitsData = await circuitsResponse.json();
    const formattedCircuits = circuitsData.MRData.CircuitTable.Circuits.map(circuit => ({
      circuitName: circuit.circuitName,
      Location: {
        locality: circuit.Location.locality,
        country: circuit.Location.country
      }
    }));
    await database.collection("circuits").deleteMany({});
    await database.collection("circuits").insertMany(formattedCircuits);

    // --- Update Fixtures Collection ---
    const scheduleData = await scheduleResponse.json();
    const races = scheduleData.MRData.RaceTable.Races;
    const formattedFixtures = races.map(race => ({
      round: race.round,
      raceName: race.raceName,
      Circuit: {
        circuitName: race.Circuit.circuitName,
        Location: {
          country: race.Circuit.Location.country
        }
      },
      date: race.date
    }));
    await database.collection("fixtures").deleteMany({});
    await database.collection("fixtures").insertMany(formattedFixtures);

    console.log('All F1 data updated successfully!');
  } catch (error) {
    console.error('Failed to update F1 data:', error);
  } finally {
    await client.close();
  }
}

cron.schedule('0 0 * * *', () => {
  updateAllData();
});

updateAllData();