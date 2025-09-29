// furious-one-backend/server.js

// --- 1. Imports ---
const express = require('express');
const cors = require('cors');
// If you're on Node.js 18+ you generally don't need to explicitly require 'node-fetch'.
// However, if you are on an older version or prefer explicit imports:
// const fetch = require('node-fetch'); // Make sure to npm install node-fetch if needed
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
require('dotenv').config(); // Load environment variables

const app = express();
const PORT = process.env.PORT || 3001;

// --- Middleware ---
app.use(express.json()); // To parse JSON bodies from requests

// Configure CORS specifically for your frontend's local development URL
// --- THIS IS THE CRITICAL CHANGE FOR DEPLOYMENT ---
app.use(cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:5173', // <--- UPDATED LINE
    methods: ['GET', 'POST', 'PUT', 'DELETE'], // Allow common HTTP methods
    credentials: true // Allow cookies, authorization headers, etc.
}));


// --- 2. MongoDB Connection (Mongoose for User Auth) ---
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/furiousone';
mongoose.connect(MONGODB_URI)
    .then(() => console.log('MongoDB connected successfully'))
    .catch(err => console.error('MongoDB connection error:', err));

// --- 3. User Model ---
const userSchema = new mongoose.Schema({
    username: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        minlength: 3
    },
    email: {
        type: String,
        required: true,
        unique: true,
        trim: true,
        lowercase: true, // Store emails as lowercase
        match: /^\S+@\S+\.\S+$/ // Basic email format validation
    },
    password: {
        type: String,
        required: true,
        minlength: 6
    }
});

const User = mongoose.model('User', userSchema);

// --- JWT Secret (Loaded from .env) ---
const JWT_SECRET = process.env.JWT_SECRET || 'supersecretjwtkeythatshouldbechangedinprod';

// --- API Endpoints ---

// NEW: Get all F1 Circuits (Live Data) - This was missing and caused the 404
app.get('/api/circuits', async (req, res) => {
    const currentYear = new Date().getFullYear();
    const apiUrl = `https://api.jolpi.ca/ergast/f1/${currentYear}/circuits.json`;
    try {
        const response = await fetch(apiUrl); // Using native fetch in Node.js 18+
        if (!response.ok) {
            console.error(`Jolpica API error for circuits! Status: ${response.status}`);
            throw new Error(`Ergast API error! status: ${response.status}`);
        }
        const data = await response.json();
        const circuits = data.MRData.CircuitTable.Circuits.map(c => ({
            id: c.circuitId,
            name: c.circuitName,
            country: c.Location.country,
            locality: c.Location.locality,
            lat: c.Location.lat,
            long: c.Location.long,
            url: c.url
        }));
        res.json(circuits);
    } catch (error) {
        console.error("Could not fetch circuits:", error.message);
        res.status(500).json({ message: "Failed to fetch circuits", error: error.message });
    }
});


// Get all F1 drivers (Live Data)
app.get('/api/drivers', async (req, res) => {
    // Uses Jolpica proxy for reliability
    const apiUrl = `https://api.jolpi.ca/ergast/f1/current/driverStandings.json`;
    try {
        const response = await fetch(apiUrl);
        if (!response.ok) {
            console.error(`Jolpica API error for drivers! Status: ${response.status}`);
            throw new Error(`Ergast API error! status: ${response.status}`);
        }
        const data = await response.json();
        // Return simple driver list
        const drivers = data.MRData.StandingsTable.StandingsLists[0].DriverStandings.map(s => ({
            name: `${s.Driver.givenName} ${s.Driver.familyName}`,
            team: s.Constructors[0].name,
            points: s.points
        }));
        res.json(drivers);
    } catch (error) {
        console.error("Could not fetch drivers:", error.message);
        res.status(500).json({ message: "Failed to fetch drivers", error: error.message });
    }
});

// Get all F1 constructors (Live Data)
app.get('/api/constructors', async (req, res) => {
    // Uses Jolpica proxy for reliability
    const apiUrl = `https://api.jolpi.ca/ergast/f1/current/constructorStandings.json`;
    try {
        const response = await fetch(apiUrl);
        if (!response.ok) {
            console.error(`Jolpica API error for constructors! Status: ${response.status}`);
            throw new Error(`Ergast API error! status: ${response.status}`);
        }
        const data = await response.json();
        const constructors = data.MRData.StandingsTable.StandingsLists[0].ConstructorStandings.map(s => ({
            name: s.Constructor.name,
            nationality: s.Constructor.nationality,
            points: s.points
        }));
        res.json(constructors);
    } catch (error) {
        console.error("Could not fetch constructors:", error.message);
        res.status(500).json({ message: "Failed to fetch constructors", error: error.message });
    }
});

// Example: Get current F1 fixtures (Live Data)
app.get('/api/fixtures', async (req, res) => {
    const currentYear = new Date().getFullYear();
    // Uses Jolpica proxy for reliability
    const apiUrl = `https://api.jolpi.ca/ergast/f1/${currentYear}.json`;
    try {
        const response = await fetch(apiUrl);
        if (!response.ok) {
            console.error(`Jolpica API error for fixtures! Status: ${response.status}`);
            return res.status(response.status).json({ message: `Ergast API error! status: ${response.status}` });
        }
        const data = await response.json();
        if (data.MRData && data.MRData.RaceTable && data.MRData.RaceTable.Races) {
            res.json(data.MRData.RaceTable.Races);
        } else {
            console.error("Ergast API returned an unexpected data structure for fixtures.");
            res.status(500).json({ message: "Ergast API returned unexpected data" });
        }
    } catch (error) {
        console.error("Could not fetch fixtures:", error.message);
        res.status(500).json({ message: "Failed to fetch fixtures", error: error.message });
    }
});

// API endpoint to get a specific race's schedule or results by round and year (Live Data)
app.get('/api/race/:year/:round', async (req, res) => {
    const { year, round } = req.params;

    // URL to attempt fetching actual race results
    const resultsApiUrl = `https://api.jolpi.ca/ergast/f1/${year}/${round}/results.json`;
    // URL to fetch general race schedule details (has sessions, etc.)
    const scheduleApiUrl = `https://api.jolpi.ca/ergast/f1/${year}/${round}.json`;

    try {
        const resultsResponse = await fetch(resultsApiUrl);
        // Use optional chaining with '?' for safer property access
        const resultsData = await resultsResponse.json();
        const raceResults = resultsData.MRData?.RaceTable?.Races?.[0];

        // Check if we actually have race results (i.e., the race has completed and has data)
        if (resultsResponse.ok && raceResults && raceResults.Results && raceResults.Results.length > 0) {
            // If valid results found, return them as a completed race
            return res.json({
                status: 'completed',
                raceName: raceResults.raceName,
                circuitName: raceResults.Circuit.circuitName,
                date: raceResults.date,
                time: raceResults.time,
                results: raceResults.Results.map(r => ({
                    position: r.position,
                    driver: `${r.Driver.givenName} ${r.Driver.familyName}`,
                    constructor: r.Constructor.name,
                    points: r.points,
                    status: r.status,
                    laps: r.laps,
                    time: r.Time ? r.Time.time : 'N/A'
                }))
            });
        } else {
            // If no valid results (either resultsResponse was not OK, or no actual results data),
            // then try to fetch the schedule details for a 'scheduled' race.
            const scheduleResponse = await fetch(scheduleApiUrl);

            if (!scheduleResponse.ok) {
                console.error(`Jolpica API error fetching SCHEDULE for ${year} round ${round}! Status: ${scheduleResponse.status}, Text: ${await scheduleResponse.text()}`);
                return res.status(scheduleResponse.status).json({ message: `Failed to fetch race schedule: ${scheduleResponse.statusText}` });
            }

            const schedData = await scheduleResponse.json();
            const race = schedData.MRData?.RaceTable?.Races?.[0]; // Safe navigation for schedule

            if (race) {
                // Return schedule as a 'scheduled' race
                return res.json({
                    status: 'scheduled',
                    raceName: race.raceName,
                    circuitName: race.Circuit.circuitName,
                    country: race.Circuit.Location.country,
                    locality: race.Circuit.Location.lat, // Corrected to use latitude for locality if needed
                    date: race.date,
                    time: race.time,
                    sessions: {
                        fp1: race.FirstPractice ? `${race.FirstPractice.date}T${race.FirstPractice.time}` : null,
                        fp2: race.SecondPractice ? `${race.SecondPractice.date}T${race.SecondPractice.time}` : null,
                        fp3: race.ThirdPractice ? `${race.ThirdPractice.date}T${race.ThirdPractice.time}` : null,
                        qualifying: race.Qualifying ? `${race.Qualifying.date}T${race.Qualifying.time}` : null,
                        sprint: race.Sprint ? `${race.Sprint.date}T${race.Sprint.time}` : null,
                        race: race.date && race.time ? `${race.date}T${race.time}` : null,
                    }
                });
            } else {
                // If even the schedule endpoint gives no race data
                console.error(`Jolpica API fetched empty race data for SCHEDULE for ${year} round ${round}.`);
                return res.status(404).json({ message: 'Race data not found for this round.' });
            }
        }

    } catch (error) {
        console.error(`Error fetching race data for ${year} round ${round}:`, error);
        res.status(500).json({ message: 'Failed to fetch race data', error: error.message });
    }
});


// --- Authentication Endpoints ---

// 4. Register New User
app.post('/api/register', async (req, res) => {
    const { username, email, password } = req.body; // <--- Include email

    try {
        // Check if username or email already exists
        let userByUsername = await User.findOne({ username });
        if (userByUsername) {
            return res.status(400).json({ message: 'Username already exists' });
        }
        let userByEmail = await User.findOne({ email }); // <--- Check email
        if (userByEmail) {
            return res.status(400).json({ message: 'Email already registered' });
        }

        const salt = await bcrypt.genSalt(10);
        const hashedPassword = await bcrypt.hash(password, salt);

        const newUser = new User({ // Renamed 'user' to 'newUser' to avoid confusion
            username,
            email,
            password: hashedPassword
        });

        await newUser.save();

        const payload = {
            user: {
                id: newUser.id,
                username: newUser.username,
                email: newUser.email
            }
        };

        jwt.sign(
            payload,
            JWT_SECRET,
            { expiresIn: '1h' },
            (err, token) => {
                if (err) {
                    console.error(err);
                    return res.status(500).send('Error signing token');
                }
                res.status(201).json({ message: 'User registered successfully', token, user: { id: newUser.id, username: newUser.username, email: newUser.email } });
            }
        );

    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error during registration');
    }
});

// 5. Login User - Cleaned up and removed duplicate
app.post('/api/login', async (req, res) => {
    const { username, password } = req.body;

    try {
        let user = await User.findOne({ username }); // Login by username
        if (!user) {
            return res.status(400).json({ message: 'Invalid Credentials' });
        }

        const isMatch = await bcrypt.compare(password, user.password);
        if (!isMatch) {
            return res.status(400).json({ message: 'Invalid Credentials' });
        }

        const payload = {
            user: {
                id: user.id,
                username: user.username,
                email: user.email // Include email in login payload
            }
        };

        jwt.sign(
            payload,
            JWT_SECRET,
            { expiresIn: '1h' },
            (err, token) => {
                if (err) {
                    console.error(err);
                    return res.status(500).send('Error signing token');
                }
                // Return email in the response
                res.json({ message: 'Logged in successfully', token, user: { id: user.id, username: user.username, email: user.email } });
            }
        );

    } catch (err) {
        console.error(err.message);
        res.status(500).send('Server Error during login');
    }
});


// --- Start Server ---
app.listen(PORT, () => {
    console.log(`Backend server running on port ${PORT}`);
});